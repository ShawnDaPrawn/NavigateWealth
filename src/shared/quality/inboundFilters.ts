/**
 * Inbound filters: rules an admin sets on the Issues screen to drop browser
 * error reports before they are stored. A report that matches a rule becomes
 * neither an issue nor an event; the rule's counter says how many were
 * dropped.
 *
 * The built-in noise rules (runtimeNoise.ts, automatedUserAgent.ts) are code:
 * they describe reports that are never worth storing for anyone. These are
 * data: what this practice has decided it does not want to hear about, such
 * as a browser extension's error or one page it knows is broken.
 *
 * Only browser reports are filtered. A server error is our own code failing,
 * and no rule on a screen can hide that.
 */

export const INBOUND_FILTER_FIELDS = ['message', 'page', 'browser'] as const;
export type InboundFilterField = (typeof INBOUND_FILTER_FIELDS)[number];

/** Short enough values match nearly everything, so a rule needs some substance. */
export const MIN_INBOUND_FILTER_VALUE = 4;
export const MAX_INBOUND_FILTER_VALUE = 200;
export const MAX_INBOUND_FILTER_NOTE = 300;
/** Every report is checked against every rule, so the list stays short. */
export const MAX_INBOUND_FILTERS = 25;

export interface InboundFilterInput {
  field: InboundFilterField;
  /** The report is dropped when this appears in the field, whatever the case. */
  value: string;
  note?: string;
}

export interface InboundFilter extends InboundFilterInput {
  id: string;
  createdAt: string;
  /** Reports dropped by this rule since it was added. */
  dropped: number;
  lastDroppedAt?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isField(value: unknown): value is InboundFilterField {
  return INBOUND_FILTER_FIELDS.includes(value as InboundFilterField);
}

/** A rule as typed on the screen, or null when it is not one we would store. */
export function cleanInboundFilterInput(raw: unknown): InboundFilterInput | null {
  if (!isRecord(raw) || !isField(raw.field) || typeof raw.value !== 'string') return null;
  const value = raw.value.trim();
  if (value.length < MIN_INBOUND_FILTER_VALUE || value.length > MAX_INBOUND_FILTER_VALUE) {
    return null;
  }
  const note = typeof raw.note === 'string' ? raw.note.trim() : '';
  return {
    field: raw.field,
    value,
    ...(note ? { note: note.slice(0, MAX_INBOUND_FILTER_NOTE) } : {}),
  };
}

export function asInboundFilters(value: unknown): InboundFilter[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    const input = cleanInboundFilterInput(raw);
    if (!input || !isRecord(raw)) return [];
    const id = typeof raw.id === 'string' ? raw.id : '';
    const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : '';
    if (!id || !createdAt) return [];
    const dropped = Number(raw.dropped);
    return [
      {
        ...input,
        id,
        createdAt,
        dropped: Number.isFinite(dropped) && dropped > 0 ? Math.floor(dropped) : 0,
        ...(typeof raw.lastDroppedAt === 'string' && raw.lastDroppedAt
          ? { lastDroppedAt: raw.lastDroppedAt }
          : {}),
      },
    ];
  });
}

/** The page a report came from, without the site: `/admin?module=calendar`. */
function pageOf(href: unknown): string {
  if (typeof href !== 'string' || !href) return '';
  try {
    const url = new URL(href);
    return `${url.pathname}${url.search}`;
  } catch {
    return href;
  }
}

/** The part of a report each field looks at. */
function fieldText(
  field: InboundFilterField,
  report: { message?: unknown; href?: unknown; userAgent?: unknown },
): string {
  if (field === 'message') return typeof report.message === 'string' ? report.message : '';
  if (field === 'page') return pageOf(report.href);
  return typeof report.userAgent === 'string' ? report.userAgent : '';
}

/** The first rule a browser report matches, if any. */
export function matchInboundFilter<T extends InboundFilterInput>(
  filters: T[],
  report: { message?: unknown; href?: unknown; userAgent?: unknown },
): T | undefined {
  return filters.find((filter) => {
    const needle = filter.value.trim().toLowerCase();
    // A rule too short to have been accepted is not applied either.
    if (needle.length < MIN_INBOUND_FILTER_VALUE) return false;
    return fieldText(filter.field, report).toLowerCase().includes(needle);
  });
}
