/**
 * One occurrence of an issue, as the Issues screen shows it, and the reading
 * of it. The Edge Function builds these from rows of `quality_issue_events`;
 * the browser reads them back through the same function, so both agree on the
 * shape and neither trusts the other's JSON.
 *
 * No user id leaves the server: the screen only needs to know whether the
 * person was signed in.
 */
import type { StackFrame } from './stackFrames.ts';

export interface IssueEvent {
  id: string;
  occurredAt: string;
  source: 'runtime-client' | 'runtime-server';
  kind: string;
  errorName?: string;
  message: string;
  /** The stack as the runtime printed it. */
  stack?: string;
  componentStack?: string;
  /** The stack as source files and lines, when it could be worked out. */
  frames: StackFrame[];
  culprit?: string;
  release?: string;
  route?: string;
  method?: string;
  path?: string;
  statusCode?: number;
  browser?: string;
  browserVersion?: string;
  os?: string;
  device?: string;
  signedIn: boolean;
  breadcrumbs: string[];
}

export interface IssueEventPage {
  /** Newest first. */
  events: IssueEvent[];
  /** Pass as `before` to read the next, older page. Absent on the last page. */
  nextBefore?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function whole(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function source(value: unknown): IssueEvent['source'] | undefined {
  return value === 'runtime-client' || value === 'runtime-server' ? value : undefined;
}

export function asStackFrames(value: unknown): StackFrame[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (!isRecord(raw)) return [];
    const file = text(raw.file);
    const line = whole(raw.line);
    if (!file || !line) return [];
    return [
      {
        function: text(raw.function),
        file,
        line,
        column: whole(raw.column),
        inApp: raw.inApp === true,
        mapped: raw.mapped === true,
      },
    ];
  });
}

export function asIssueEvent(raw: unknown): IssueEvent | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'number' ? String(raw.id) : text(raw.id);
  const occurredAt = text(raw.occurredAt);
  const from = source(raw.source);
  if (!id || !occurredAt || !from) return null;
  return {
    id,
    occurredAt,
    source: from,
    kind: text(raw.kind) ?? '',
    errorName: text(raw.errorName),
    message: text(raw.message) ?? '',
    stack: text(raw.stack),
    componentStack: text(raw.componentStack),
    frames: asStackFrames(raw.frames),
    culprit: text(raw.culprit),
    release: text(raw.release),
    route: text(raw.route),
    method: text(raw.method),
    path: text(raw.path),
    statusCode: whole(raw.statusCode),
    browser: text(raw.browser),
    browserVersion: text(raw.browserVersion),
    os: text(raw.os),
    device: text(raw.device),
    signedIn: raw.signedIn === true,
    breadcrumbs: Array.isArray(raw.breadcrumbs)
      ? raw.breadcrumbs.filter((crumb): crumb is string => typeof crumb === 'string')
      : [],
  };
}

export function asIssueEventPage(value: unknown): IssueEventPage {
  if (!isRecord(value) || !Array.isArray(value.events)) return { events: [] };
  return {
    events: value.events.flatMap((raw) => {
      const event = asIssueEvent(raw);
      return event ? [event] : [];
    }),
    nextBefore: text(value.nextBefore),
  };
}
