/**
 * ****************************************************************************
 * RUNTIME SERVER ISSUE RECORDER
 * ****************************************************************************
 *
 * The in-house quality-issues pipeline already ingests CI reports, a security
 * feed, and CLIENT runtime errors (source: 'runtime-client', written by the
 * `/runtime-client` route in quality-issues-routes.ts). The 'runtime-server'
 * source was defined in the schema (shared/quality/qualityIssues.ts) but never
 * populated — so unhandled Edge Function exceptions only ever hit stderr and
 * never surfaced on the quality dashboard.
 *
 * This module closes that gap (the "extend in-house reporter / backend" half of
 * the error-monitoring work): `recordRuntimeServerIssue` is called from the
 * root 5xx observer in create-app.ts for EVERY 5xx response — thrown
 * exceptions (the error handler hands its Error over through the request
 * context) and the ~350 routes that catch their own failure and answer
 * `c.json({ error }, 500)`, which never reach the error handler at all. It
 * persists a deduplicated,
 * occurrence-counted issue into KV under RUNTIME_SERVER_ISSUES_KEY. The routes
 * module folds these into the dashboard snapshot alongside client issues, so
 * they get the same fingerprinting, recurrence detection, and task automation.
 *
 * Design rules:
 *   - MUST NEVER throw — this runs inside the error handler. All work is wrapped
 *     in try/catch and failures are swallowed (monitoring must not create a
 *     second user-facing failure).
 *   - No new env/secrets — reuses the existing KV store (Supabase service role).
 *   - Expected errors (validation, not-found, other APIError subclasses) are NOT
 *     recorded here; the caller only invokes this for unexpected 500s, and for a
 *     scheduled job that was refused (refused-jobs.ts).
 */

import * as kv from './kv_store.tsx';
import { createKvRepository } from './repositories/kv-repository.ts';
import {
  createQualityIssueFingerprint,
  inferQualityIssueCategory,
  inferQualityIssuePriority,
  type QualityIssue,
} from '../../../shared/quality/qualityIssues.ts';
import { RUNTIME_SERVER_KEY_PREFIX, mergeLegacyIssueList } from './quality-issues-normalize.ts';
import { recordQualityIssueEvent } from './quality-issue-events.ts';
import { describeRefusedJob, mayWriteRefusal } from './refused-jobs.ts';
import {
  cleanErrorMessage,
  describeRuntimeIssue,
  normalizeMessageForGrouping,
} from '../../../shared/quality/issueLabels.ts';

/** The shared array these issues used to live in. Still read; no longer written. */
export const RUNTIME_SERVER_ISSUES_KEY = 'quality_issues:runtime_server';
/** One row per fingerprint, so two 500s at once cannot overwrite each other's issue. */
const serverIssuesRepo = createKvRepository<QualityIssue>(RUNTIME_SERVER_KEY_PREFIX);
const MAX_RUNTIME_SERVER_ISSUES = 100;
const MAX_MESSAGE_LENGTH = 5000;
const MAX_STACK_LENGTH = 3000;
const MAX_BODY_CHARS = 4000;

export interface RuntimeServerIssueInput {
  /** The signed-in user the request was made as, when there was one. */
  userId?: string;
  /** A scheduled job that was turned away (4xx), not a failure: see refused-jobs.ts. */
  refusedJob?: boolean;
  /** The thrown exception, when the 500 came from the shared error handler. */
  error?: Error | null;
  /**
   * The body of a 5xx response a route built by hand (`c.json({error}, 500)`).
   * ~350 routes catch their own failures this way and never reach the error
   * handler, so the body is the only description of what went wrong. Read in
   * the background; a promise so the caller never waits on it.
   */
  responseBody?: Promise<string | undefined> | string;
  path?: string;
  method?: string;
  statusCode?: number;
  requestId?: string;
}

function truncate(value: string | undefined, maxLength: number): string | undefined {
  if (!value) return undefined;
  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
}

function buildIssueId(fingerprint: string): string {
  return `runtime-server:${fingerprint}`
    .toLowerCase()
    .replace(/[^a-z0-9:_./<>-]+/g, '-')
    .slice(0, 180);
}

/**
 * Pull the human-readable reason out of an error response body. Routes use a
 * handful of shapes: `{error}`, `{message}`, `{error, details}`, or plain text.
 */
export function messageFromResponseBody(body: string | undefined): string | undefined {
  if (!body) return undefined;
  const trimmed = body.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const pick = (value: unknown): string | undefined =>
      typeof value === 'string' && value.trim()
        ? value.trim()
        : value &&
            typeof value === 'object' &&
            typeof (value as { message?: unknown }).message === 'string'
          ? ((value as { message: string }).message || '').trim() || undefined
          : undefined;
    const primary = pick(parsed.error) ?? pick(parsed.message);
    const details = pick(parsed.details) ?? pick(parsed.detail);
    if (primary && details && !primary.includes(details)) return `${primary}: ${details}`;
    return primary ?? details;
  } catch {
    // HTML error pages carry nothing useful beyond their title.
    const title = trimmed.match(/<title>([^<]+)<\/title>/i)?.[1];
    return (title ?? trimmed).slice(0, 300);
  }
}

/** Read the persisted server-runtime issues (used by the dashboard snapshot). */
export async function getRuntimeServerIssues(): Promise<QualityIssue[]> {
  try {
    return mergeLegacyIssueList(
      await serverIssuesRepo.listAll('quality dashboard snapshot'),
      await getLegacyServerIssues(),
    ).sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  } catch {
    return [];
  }
}

async function getLegacyServerIssues(): Promise<QualityIssue[]> {
  const issues = (await kv.get(RUNTIME_SERVER_ISSUES_KEY)) as QualityIssue[] | null;
  return Array.isArray(issues) ? issues : [];
}

/**
 * Serialises this isolate's writes.
 *
 * SECURITY-AUDIT A17: recording an issue is a read-modify-write, and `kv.set`
 * is a bare upsert with no compare-and-set. While every issue shared one row,
 * two concurrent 500s read the same snapshot and the second write discarded
 * the first's issue or its count, under-reporting during exactly the incident
 * the dashboard exists to surface.
 *
 * Each issue now has its own row, so two different failures can no longer
 * overwrite each other, in this isolate or across isolates. What is left is
 * two occurrences of the SAME failure in different isolates losing one
 * increment of that row's counter. The chain below removes the same-isolate
 * half of that, and the counter is no longer the record: every occurrence is
 * also a row in `quality_issue_events`, written with a plain insert.
 */
let writeChain: Promise<void> = Promise.resolve();

/**
 * Record an issue WITHOUT blocking the caller's response.
 *
 * The `await` this replaces sat on the error path of every route behind the 77
 * lazy mounts, so each unexpected 500 paid two serialised Supabase round-trips
 * before responding — worst during a downstream outage, when the same degraded
 * project is what makes them slow, and the error path amplifies its own load.
 *
 * Dropping the `await` outright would be wrong: the isolate may suspend as soon
 * as the response is returned, losing the write. `EdgeRuntime.waitUntil` is the
 * supported way to keep work alive past the response in Supabase's edge runtime,
 * so it is used when present and awaited otherwise — which keeps the previous
 * behaviour exactly in the Vitest suite and any runtime without the hook.
 */
export function scheduleRuntimeServerIssue(input: RuntimeServerIssueInput): Promise<void> {
  const pending = recordRuntimeServerIssue(input);

  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } })
    .EdgeRuntime;

  if (typeof runtime?.waitUntil === 'function') {
    runtime.waitUntil(pending);
    return Promise.resolve();
  }

  return pending;
}

/**
 * Persist an unhandled server exception as a 'runtime-server' quality issue.
 * Deduplicates by fingerprint (error class + route shape + message shape) and increments an
 * occurrence counter, mirroring the `/runtime-client` ingest behaviour.
 *
 * Prefer {@link scheduleRuntimeServerIssue} from a request path — this one
 * resolves only once the KV write has completed.
 */
export async function recordRuntimeServerIssue(input: RuntimeServerIssueInput): Promise<void> {
  if (input.refusedJob && !mayWriteRefusal()) return;
  // Queue behind any write already in flight in this isolate, so two concurrent
  // 500s cannot both read the same snapshot. Failures are swallowed inside the
  // body below, so the chain cannot be poisoned by one bad write.
  const queued = writeChain.then(() => writeIssue(input));
  writeChain = queued;
  return queued;
}

async function writeIssue(input: RuntimeServerIssueInput): Promise<void> {
  try {
    const now = new Date().toISOString();
    const { error, path, method, statusCode, requestId, refusedJob } = input;

    let bodyMessage: string | undefined;
    try {
      bodyMessage = messageFromResponseBody(await input.responseBody);
    } catch {
      bodyMessage = undefined;
    }

    // Generic wrapper text from the shared handler says nothing; prefer the
    // exception, then whatever the route wrote into its response.
    const genericBody = !bodyMessage || /^An unexpected error occurred$/i.test(bodyMessage);
    const rawMessage =
      error?.message || (!genericBody ? bodyMessage : undefined) || 'Unhandled server error';
    const errorName = error?.name || (statusCode ? `HTTP ${statusCode}` : 'ServerError');
    const kind = refusedJob
      ? 'scheduled-job-refused'
      : error
        ? 'server-exception'
        : 'server-error-response';
    const labels = describeRuntimeIssue({
      kind,
      errorName,
      message: rawMessage,
      stack: error?.stack,
      method,
      path,
      statusCode,
    });

    const ruleId = (error?.name || `http-${statusCode || 500}`).slice(0, 120);
    const route = labels.route || 'edge-function';
    const filePath = `${(method || '').toUpperCase()} ${route}`.trim().slice(0, 240);
    if (refusedJob) Object.assign(labels, describeRefusedJob(filePath, statusCode, rawMessage));
    const category = inferQualityIssueCategory('runtime-server', ruleId);
    const priority = inferQualityIssuePriority({
      source: 'runtime-server',
      severity: 'error',
      category,
    });
    // Group by route SHAPE + message SHAPE, so the same failure on different
    // records is one issue and two different failures on one route are two.
    const fingerprint = createQualityIssueFingerprint({
      source: 'runtime-server',
      category,
      ruleId,
      title: refusedJob ? kind : normalizeMessageForGrouping(cleanErrorMessage(rawMessage)),
      filePath: refusedJob ? undefined : filePath,
    });

    const details = [
      method && path ? `Request: ${method} ${path}` : path ? `Path: ${path}` : '',
      statusCode ? `Status: ${statusCode}` : '',
      requestId ? `Request-ID: ${requestId}` : '',
      error?.stack ? `Stack:\n${truncate(error.stack, MAX_STACK_LENGTH)}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const id = buildIssueId(fingerprint);

    const stored = (await serverIssuesRepo.get(fingerprint)) ?? undefined;
    // No row yet: carry over the count from the shared array, if it has one.
    const existing =
      stored ??
      (await getLegacyServerIssues()).find(
        (issue) => issue.fingerprint === fingerprint || issue.id === id,
      );

    const nextIssue: QualityIssue = {
      id,
      source: 'runtime-server',
      category,
      priority,
      fingerprint,
      severity: 'error',
      status: 'open',
      title: labels.title,
      message: rawMessage.slice(0, MAX_MESSAGE_LENGTH),
      summary: labels.summary,
      likelyCause: labels.likelyCause,
      area: labels.area,
      route: labels.route,
      details: details.slice(0, MAX_MESSAGE_LENGTH),
      filePath,
      ruleId,
      firstSeenAt: existing?.firstSeenAt ?? now,
      lastSeenAt: now,
      occurrences: (existing?.occurrences ?? 0) + 1,
    };

    await serverIssuesRepo.put(fingerprint, nextIssue);
    if (!stored) await trimServerIssues();

    await recordQualityIssueEvent({
      fingerprint,
      source: 'runtime-server',
      kind,
      errorName,
      message: nextIssue.message,
      stack: truncate(error?.stack, MAX_STACK_LENGTH),
      area: labels.area,
      route: labels.route,
      method,
      path,
      statusCode,
      userId: input.userId,
      requestIds: requestId ? [requestId] : undefined,
    });
  } catch {
    // Monitoring must never create a second failure inside the error handler.
  }
}

/** Only a new row can take the store over its cap; keep the most recently seen. */
async function trimServerIssues(): Promise<void> {
  const rows = (await serverIssuesRepo.listAll('trim server issues to cap')).filter(Boolean);
  if (rows.length <= MAX_RUNTIME_SERVER_ISSUES) return;
  const dropped = rows
    .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
    .slice(MAX_RUNTIME_SERVER_ISSUES);
  await serverIssuesRepo.removeMany(dropped.map((issue) => issue.fingerprint));
}

/**
 * Read at most MAX_BODY_CHARS of a cloned error response. Never throws.
 */
export async function readErrorBody(response: Response): Promise<string | undefined> {
  try {
    const text = await response.text();
    return text.slice(0, MAX_BODY_CHARS);
  } catch {
    return undefined;
  }
}
