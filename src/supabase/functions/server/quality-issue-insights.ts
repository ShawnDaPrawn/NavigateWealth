/**
 * Reads of the events table for the Issues screen: how often each issue has
 * happened lately (the list), the full picture of one issue, and its events
 * one at a time (its page).
 *
 * The counting is done in the database (`quality_issue_overview`,
 * `quality_issue_insights`, migration quality_issue_insights), so nothing here
 * loads events to add them up. quality-issue-events.ts is the only writer.
 */
import {
  asIssueInsights,
  asIssueOverview,
  type IssueInsights,
  type IssueOverview,
} from '../../../shared/quality/issueInsights.ts';
import {
  asIssueEvent,
  type IssueEvent,
  type IssueEventPage,
} from '../../../shared/quality/issueEvents.ts';
import { getClient } from './quality-issue-events.ts';

/** A fingerprint is at most 160 characters when the server writes one. */
const MAX_FINGERPRINT_LENGTH = 240;

export function cleanFingerprint(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= MAX_FINGERPRINT_LENGTH ? trimmed : null;
}

async function callReadFunction(name: string, args: Record<string, unknown>): Promise<unknown> {
  const client = getClient();
  if (!client) throw new Error('The events table is not reachable from this environment.');
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(`${name} failed: ${error.message}`);
  return data;
}

/** Recent activity for every issue that has had an event in the last 14 days. */
export async function loadIssueOverview(): Promise<IssueOverview> {
  return asIssueOverview(await callReadFunction('quality_issue_overview', {}));
}

/** Totals, series and breakdowns for one issue. */
export async function loadIssueInsights(fingerprint: string): Promise<IssueInsights> {
  return asIssueInsights(
    await callReadFunction('quality_issue_insights', { p_fingerprint: fingerprint }),
  );
}

/** How many events one page holds. The screen shows one at a time. */
export const EVENTS_PAGE_SIZE = 20;

const EVENT_COLUMNS =
  'id, occurred_at, source, kind, error_name, message, stack, component_stack, frames, culprit, ' +
  'release, route, method, path, status_code, browser, browser_version, os, device, user_id, ' +
  'breadcrumbs';

type EventRow = Record<string, unknown>;

const CURSOR_PATTERN =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2}))_(\d{1,18})$/;

/**
 * The cursor names the last event already shown: its time exactly as the
 * database printed it (to the microsecond), an underscore, and its id. The id
 * settles the order of two events at the same instant, so neither is skipped
 * at a page boundary. Anything else is no cursor.
 */
export function cleanEventCursor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = CURSOR_PATTERN.exec(value.trim());
  if (!match || !Number.isFinite(Date.parse(match[1]))) return null;
  return match[0];
}

function cursorOf(row: EventRow): string | undefined {
  return cleanEventCursor(`${String(row.occurred_at ?? '')}_${String(row.id ?? '')}`) ?? undefined;
}

function toIssueEvent(row: EventRow): IssueEvent | null {
  return asIssueEvent({
    id: row.id,
    occurredAt: row.occurred_at,
    source: row.source,
    kind: row.kind,
    errorName: row.error_name,
    message: row.message,
    stack: row.stack,
    componentStack: row.component_stack,
    frames: row.frames,
    culprit: row.culprit,
    release: row.release,
    route: row.route,
    method: row.method,
    path: row.path,
    statusCode: row.status_code,
    browser: row.browser,
    browserVersion: row.browser_version,
    os: row.os,
    device: row.device,
    // Whether, not who: the id stays on the server.
    signedIn: typeof row.user_id === 'string' && row.user_id !== '',
    breadcrumbs: row.breadcrumbs,
  });
}

/** One page of an issue's events, newest first. */
export async function listIssueEvents(
  fingerprint: string,
  before?: string | null,
): Promise<IssueEventPage> {
  const client = getClient();
  if (!client) throw new Error('The events table is not reachable from this environment.');

  let query = client
    .from('quality_issue_events')
    .select(EVENT_COLUMNS)
    .eq('fingerprint', fingerprint)
    .order('occurred_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(EVENTS_PAGE_SIZE + 1);
  const cursor = before ? CURSOR_PATTERN.exec(before) : null;
  if (cursor) {
    // Both parts matched CURSOR_PATTERN, so neither can break out of the filter.
    const [, at, id] = cursor;
    query = query.or(`occurred_at.lt."${at}",and(occurred_at.eq."${at}",id.lt.${id})`);
  }
  const { data, error } = await query;
  if (error) throw new Error(`Reading issue events failed: ${error.message}`);

  const rows = (data ?? []) as unknown as EventRow[];
  const page = rows.slice(0, EVENTS_PAGE_SIZE);

  const last = page.at(-1);
  return {
    events: page.flatMap((row) => {
      const event = toIssueEvent(row);
      return event ? [event] : [];
    }),
    nextBefore: rows.length > EVENTS_PAGE_SIZE && last ? cursorOf(last) : undefined,
  };
}
