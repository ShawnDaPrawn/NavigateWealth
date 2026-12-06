/**
 * One row per error occurrence, in `public.quality_issue_events`
 * (migration 20261206120846).
 *
 * The per-issue rows in the key-value table are a summary: a title, a count,
 * the latest stack. This is what they summarise. It is what lets the Issues
 * screen show how often an error happens, in which browsers and releases, and
 * what any one occurrence looked like.
 *
 * WRITING NEVER BREAKS REPORTING, and reporting never breaks the request it
 * describes: every failure here is swallowed. Outside the Edge Function (no
 * SUPABASE_URL, which is every unit test) it is a no-op.
 *
 * A stack is stored twice: as the runtime printed it, and, where it could be
 * worked out, as frames naming source files and lines.
 *
 * What is NOT stored: an email address, a query string (URLs arrive already
 * reduced to origin + path), and the raw user agent (a browser family is
 * enough for a breakdown).
 */

import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import { parseUserAgent } from '../../../shared/quality/userAgentInfo.ts';
import { culpritOf, describeServerFrames } from '../../../shared/quality/stackFrames.ts';
import { symbolicateStack, type ReadableStack } from './quality-issue-sourcemaps.ts';

export interface QualityIssueEventInput {
  fingerprint: string;
  source: 'runtime-client' | 'runtime-server';
  kind: string;
  errorName?: string;
  message: string;
  stack?: string;
  componentStack?: string;
  release?: string;
  area?: string;
  route?: string;
  url?: string;
  method?: string;
  path?: string;
  statusCode?: number;
  userAgent?: string;
  userId?: string;
  anonymous?: boolean;
  breadcrumbs?: string[];
  requestIds?: string[];
}

/** A request id as this server issues them, and nothing that merely looks like text. */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{6,80}$/;

export function cleanRequestIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.filter(
    (entry): entry is string => typeof entry === 'string' && REQUEST_ID_PATTERN.test(entry),
  );
  return [...new Set(ids)].slice(-10);
}

/** The row exactly as it is handed to `record_quality_issue_event`. Exported for tests. */
export function toEventRow(
  event: QualityIssueEventInput,
  readable?: ReadableStack | null,
): Record<string, unknown> {
  const agent = event.userAgent ? parseUserAgent(event.userAgent) : undefined;
  return {
    fingerprint: event.fingerprint,
    source: event.source,
    kind: event.kind,
    error_name: event.errorName || null,
    message: event.message,
    stack: event.stack || null,
    component_stack: event.componentStack || null,
    frames: readable && readable.frames.length > 0 ? readable.frames : null,
    culprit: readable?.culprit || null,
    release: event.release || null,
    area: event.area || null,
    route: event.route || null,
    url: event.url || null,
    method: event.method ? event.method.toUpperCase() : null,
    path: event.path || null,
    status_code: typeof event.statusCode === 'number' ? String(event.statusCode) : null,
    browser: agent?.browser ?? null,
    browser_version: agent?.browserVersion || null,
    os: agent?.os ?? null,
    device: agent?.device ?? null,
    user_id: event.userId || null,
    anonymous: event.anonymous === true,
    breadcrumbs: event.breadcrumbs && event.breadcrumbs.length > 0 ? event.breadcrumbs : null,
    request_ids: cleanRequestIds(event.requestIds),
  };
}

let _client: ReturnType<typeof createClient> | null | undefined;

/** The service-role client for the events table, or null where there is none. */
export function getClient(): ReturnType<typeof createClient> | null {
  if (_client !== undefined) return _client;
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  _client = url && key ? createClient(url, key) : null;
  return _client;
}

/** Test seam: drop the cached client so a test can change the environment. */
export function __resetQualityIssueEventsForTests(): void {
  _client = undefined;
}

/**
 * The stack as source files and lines. A server stack already names them; a
 * browser stack names the minified bundle and needs the build's source map
 * (quality-issue-sourcemaps.ts). Null when there is nothing better than the
 * raw text.
 */
async function readableStack(event: QualityIssueEventInput): Promise<ReadableStack | null> {
  if (!event.stack) return null;
  if (event.source === 'runtime-server') {
    const frames = describeServerFrames(event.stack);
    return frames.some((frame) => frame.mapped) ? { frames, culprit: culpritOf(frames) } : null;
  }
  return symbolicateStack(event.stack).catch(() => null);
}

/** Write one occurrence. Resolves when written, refused by the cap, or failed. */
export async function recordQualityIssueEvent(event: QualityIssueEventInput): Promise<void> {
  try {
    const client = getClient();
    if (!client) return;
    await client.rpc('record_quality_issue_event', {
      p_event: toEventRow(event, await readableStack(event)),
    });
  } catch {
    // The summary row has already counted this occurrence.
  }
}

/**
 * Write one occurrence without holding the response for it. `waitUntil` keeps
 * the work alive past the response on the edge runtime; where there is no such
 * hook (tests, any other runtime) the write is awaited instead.
 */
export function scheduleQualityIssueEvent(event: QualityIssueEventInput): Promise<void> {
  const pending = recordQualityIssueEvent(event);
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } })
    .EdgeRuntime;
  if (typeof runtime?.waitUntil === 'function') {
    runtime.waitUntil(pending);
    return Promise.resolve();
  }
  return pending;
}
