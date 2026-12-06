/**
 * What the Issues screen learns from the events of an issue, and the reading
 * of it. The database works the numbers out (`quality_issue_overview` and
 * `quality_issue_insights`); both the Edge Function and the browser read the
 * answer through here, so a shape the database did not send becomes zeros and
 * empty lists, never a crash on the screen.
 */

/** Per issue, for the list. */
export interface IssueOverviewEntry {
  /** This hour and the 23 before it. */
  events24h: number;
  /** Today and the 13 days before it: always the sum of `daily`. */
  events14d: number;
  /** Signed-in people who hit it in the last 14 days. */
  users: number;
  /** Events per day, oldest first, today last: 14 numbers. */
  daily: number[];
  /** The line of our code the newest event points at, e.g. `src/a.tsx:42 in save`. */
  culprit?: string;
}

export type IssueOverview = Record<string, IssueOverviewEntry>;

export interface IssueSeriesPoint {
  /** The start of the bucket: an ISO time for an hour, `yyyy-mm-dd` for a day. */
  t: string;
  n: number;
}

export interface IssueBreakdownItem {
  /** '' when the event did not say. */
  value: string;
  n: number;
}

export const ISSUE_BREAKDOWN_DIMENSIONS = ['browser', 'os', 'device', 'release', 'route'] as const;
export type IssueBreakdownDimension = (typeof ISSUE_BREAKDOWN_DIMENSIONS)[number];

/** For one issue. Events are kept for 90 days, so every figure is "in that time". */
export interface IssueInsights {
  total: number;
  /** This hour and the 23 before it: always the sum of `hourly`. */
  events24h: number;
  /** Today and the 13 days before it: always the sum of the last 14 of `daily`. */
  events14d: number;
  /** Signed-in people who hit it. */
  users: number;
  /** Events from visitors who were not signed in. */
  signedOutEvents: number;
  firstEventAt?: string;
  lastEventAt?: string;
  /** The last 24 hours, one point an hour, oldest first. */
  hourly: IssueSeriesPoint[];
  /** The last 90 days in Africa/Johannesburg, one point a day, oldest first. */
  daily: IssueSeriesPoint[];
  /** The most common values of each dimension, most common first. */
  breakdowns: Partial<Record<IssueBreakdownDimension, IssueBreakdownItem[]>>;
}

export const OVERVIEW_DAYS = 14;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function count(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function asIssueOverview(value: unknown): IssueOverview {
  if (!isRecord(value)) return {};
  const overview: IssueOverview = {};
  for (const [fingerprint, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue;
    const daily = Array.isArray(raw.daily) ? raw.daily.slice(-OVERVIEW_DAYS).map(count) : [];
    while (daily.length < OVERVIEW_DAYS) daily.unshift(0);
    overview[fingerprint] = {
      events24h: count(raw.events24h),
      events14d: count(raw.events14d),
      users: count(raw.users),
      daily,
      culprit: text(raw.culprit),
    };
  }
  return overview;
}

function asSeries(value: unknown): IssueSeriesPoint[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((point) =>
    isRecord(point) && typeof point.t === 'string' ? [{ t: point.t, n: count(point.n) }] : [],
  );
}

function asBreakdown(value: unknown): IssueBreakdownItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    isRecord(item) && count(item.n) > 0
      ? [{ value: typeof item.value === 'string' ? item.value : '', n: count(item.n) }]
      : [],
  );
}

export function emptyIssueInsights(): IssueInsights {
  return {
    total: 0,
    events24h: 0,
    events14d: 0,
    users: 0,
    signedOutEvents: 0,
    hourly: [],
    daily: [],
    breakdowns: {},
  };
}

export function asIssueInsights(value: unknown): IssueInsights {
  if (!isRecord(value)) return emptyIssueInsights();
  const rawBreakdowns = isRecord(value.breakdowns) ? value.breakdowns : {};
  const breakdowns: IssueInsights['breakdowns'] = {};
  for (const dimension of ISSUE_BREAKDOWN_DIMENSIONS) {
    const items = asBreakdown(rawBreakdowns[dimension]);
    if (items.length > 0) breakdowns[dimension] = items;
  }
  return {
    total: count(value.total),
    events24h: count(value.events24h),
    events14d: count(value.events14d),
    users: count(value.users),
    signedOutEvents: count(value.signedOutEvents),
    firstEventAt: text(value.firstEventAt),
    lastEventAt: text(value.lastEventAt),
    hourly: asSeries(value.hourly),
    daily: asSeries(value.daily),
    breakdowns,
  };
}
