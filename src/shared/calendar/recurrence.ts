/**
 * Events that repeat. One is saved as a single row: its first meeting and a
 * rule. The calendar, the clash check, the morning email and Vasco work the
 * other meetings out here, so that they agree.
 */
export type RecurrenceFrequency = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RecurrenceState {
  frequency: RecurrenceFrequency;
  interval: number;
  /** `yyyy-MM-dd` or empty. */
  endDate: string;
}

export const DEFAULT_RECURRENCE: RecurrenceState = { frequency: 'none', interval: 1, endDate: '' };

/** Parse the JSON rule the backend stores. Unreadable rules become "none". */
export function parseRecurrenceRule(rule: string | null | undefined): RecurrenceState {
  if (!rule) return DEFAULT_RECURRENCE;
  try {
    const parsed = JSON.parse(rule) as Partial<{
      frequency: string;
      interval: number;
      endDate: string | null;
    }>;
    const frequency = parsed.frequency;
    if (
      frequency !== 'daily' &&
      frequency !== 'weekly' &&
      frequency !== 'monthly' &&
      frequency !== 'yearly'
    ) {
      return DEFAULT_RECURRENCE;
    }
    const interval = Number(parsed.interval);
    return {
      frequency,
      interval: Number.isFinite(interval) && interval >= 1 ? Math.floor(interval) : 1,
      endDate: typeof parsed.endDate === 'string' ? parsed.endDate : '',
    };
  } catch {
    return DEFAULT_RECURRENCE;
  }
}

const DAY_MS = 86_400_000;
/** Meetings are held at South African times, which have no summer time. */
const SA_OFFSET_MS = 2 * 3_600_000;

/** The start of the meeting `n` days, weeks, months or years after the first. */
function startAfter(first: number, frequency: RecurrenceFrequency, n: number): number {
  if (frequency === 'daily') return first + n * DAY_MS;
  if (frequency === 'weekly') return first + n * 7 * DAY_MS;
  const day = new Date(first + SA_OFFSET_MS);
  const year = day.getUTCFullYear();
  const month = day.getUTCMonth() + (frequency === 'yearly' ? n * 12 : n);
  // Counted from the first meeting each time, so one on the 31st is held on
  // 28 February and is back on 31 March.
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const moved = Date.UTC(year, month, Math.min(day.getUTCDate(), lastDay));
  return moved + (day.getTime() % DAY_MS) - SA_OFFSET_MS;
}

/**
 * The meetings of an event that start from `from` up to, and not including,
 * `to`. They keep the event's id: opening one opens the whole series.
 */
export function meetingsBetween<
  T extends { start_at: string; end_at: string; recurrence_rule?: string | null },
>(event: T, from: Date, to: Date): T[] {
  const first = Date.parse(event.start_at);
  const length = Date.parse(event.end_at) - first;
  const { frequency, interval, endDate } = parseRecurrenceRule(event.recurrence_rule);
  const found: T[] = [];
  for (let n = 0; ; n += interval) {
    const start = n === 0 ? first : startAfter(first, frequency, n);
    if (!(start < to.getTime())) return found;
    const day = new Date(start + SA_OFFSET_MS).toISOString().slice(0, 10);
    if (n > 0 && endDate && day > endDate) return found;
    if (n === 0 && start >= from.getTime()) found.push(event);
    if (frequency === 'none' || !Number.isFinite(length)) return found;
    if (n > 0 && start >= from.getTime()) {
      const [start_at, end_at] = [start, start + length].map((at) => new Date(at).toISOString());
      found.push({ ...event, start_at, end_at });
    }
  }
}
