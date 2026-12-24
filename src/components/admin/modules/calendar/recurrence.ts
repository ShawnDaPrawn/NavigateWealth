import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  differenceInCalendarDays,
  differenceInCalendarMonths,
  differenceInCalendarYears,
  endOfDay,
  isValid,
  parseISO,
  startOfDay,
} from 'date-fns';
import type { CalendarEvent } from './types';

export type RecurrenceFrequency = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RecurrenceState {
  frequency: RecurrenceFrequency;
  interval: number;
  /** `yyyy-MM-dd` or empty. */
  endDate: string;
}

export const DEFAULT_RECURRENCE: RecurrenceState = { frequency: 'none', interval: 1, endDate: '' };

/** Longest a recurring series may run from its start date, in years. */
export const MAX_RECURRENCE_YEARS = 2;

/** Parse the JSON rule the backend stores. Unreadable rules become "none". */
export function parseRecurrenceRule(rule: string | null | undefined): RecurrenceState {
  // Birthdays and renewals are already individual yearly rows.
  if (!rule || !rule.trimStart().startsWith('{')) return DEFAULT_RECURRENCE;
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

/** Serialise the form state to the backend's JSON rule, or null for "none". */
export function buildRecurrenceRule(state: RecurrenceState): string | null {
  if (state.frequency === 'none') return null;
  return JSON.stringify({
    frequency: state.frequency,
    interval: state.interval,
    endDate: state.endDate || null,
  });
}

/**
 * Validate the recurrence end date against the event start. Returns an error
 * message, or null when the state is acceptable.
 */
export function recurrenceError(state: RecurrenceState, start: Date): string | null {
  if (state.frequency === 'none' || !state.endDate) return null;
  const until = parseISO(state.endDate);
  if (!isValid(until)) return 'Choose a valid end date for the repeat.';
  if (until < startOfDay(start)) return 'The repeat end date must be after the event start.';
  const limit = addYears(start, MAX_RECURRENCE_YEARS);
  if (until > limit) return `Repeats cannot run more than ${MAX_RECURRENCE_YEARS} years.`;
  return null;
}

export const FREQUENCY_UNIT: Record<Exclude<RecurrenceFrequency, 'none'>, [string, string]> = {
  daily: ['day', 'days'],
  weekly: ['week', 'weeks'],
  monthly: ['month', 'months'],
  yearly: ['year', 'years'],
};

const units = {
  daily: { distance: differenceInCalendarDays, add: addDays },
  weekly: { distance: (a: Date, b: Date) => differenceInCalendarDays(a, b) / 7, add: addWeeks },
  monthly: { distance: differenceInCalendarMonths, add: addMonths },
  yearly: { distance: differenceInCalendarYears, add: addYears },
};

/**
 * Only generate starts in the requested window, even for open-ended series.
 * Use local calendar units, always relative to the first appointment, so a
 * 31 January meeting can fall on 28 February and still return to 31 March.
 */
function* startsInRange(first: Date, rule: RecurrenceState, from: Date, through: Date) {
  if (first > through || !isValid(first)) return;
  if (rule.frequency === 'none') {
    if (first >= from) yield first;
    return;
  }
  const end = rule.endDate ? endOfDay(parseISO(rule.endDate)) : through;
  if (!isValid(end) || end < first) {
    if (first >= from) yield first;
    return;
  }
  const { add, distance } = units[rule.frequency];
  const stride = Math.max(1, Math.floor(rule.interval));
  const initial = Math.max(0, Math.floor(distance(from, first) / stride));
  for (let index = initial; ; index++) {
    const start = add(first, index * stride);
    if (!isValid(start) || start > through || start > end) return;
    if (start >= from) yield start;
  }
}

/** Occurrences keep the saved ID. Opening one must edit the original series. */
function atTime(event: CalendarEvent, start: Date, duration: number): CalendarEvent {
  if (start.getTime() === Date.parse(event.start_at)) return event;
  return {
    ...event,
    start_at: start.toISOString(),
    end_at: new Date(start.getTime() + duration).toISOString(),
  };
}

export function eventsInRange(events: CalendarEvent[], from: Date, through: Date) {
  const result: CalendarEvent[] = [];
  for (const event of events) {
    const first = new Date(event.start_at);
    if (first > through || !isValid(first)) continue;
    const duration = Date.parse(event.end_at) - first.getTime();
    const rule = parseRecurrenceRule(event.recurrence_rule);
    if (rule.frequency === 'none' || !Number.isFinite(duration)) {
      if (first >= from) result.push(event);
      continue;
    }
    for (const start of startsInRange(first, rule, from, through)) {
      result.push(atTime(event, start, duration));
    }
  }
  return result;
}

/**
 * Compare two ordered sequences of half-open appointment intervals. A new
 * open-ended series is checked over the form's two-year planning horizon.
 * Existing series can start years earlier, including overnight meetings.
 */
export function findConflict(
  events: CalendarEvent[],
  start: Date,
  end: Date,
  excludeId?: string | null,
  repeat: RecurrenceState = DEFAULT_RECURRENCE,
): CalendarEvent | null {
  const duration = end.getTime() - start.getTime();
  const proposed = Array.from(
    startsInRange(start, repeat, start, addYears(start, MAX_RECURRENCE_YEARS)),
    (date) => date.getTime(),
  );
  if (!proposed.length || duration <= 0) return null;
  const through = new Date(proposed[proposed.length - 1] + duration);
  let conflict: CalendarEvent | null = null;
  for (const event of events) {
    if (event.id === excludeId || event.status === 'cancelled' || event.status === 'completed')
      continue;
    const first = new Date(event.start_at);
    const length = Date.parse(event.end_at) - first.getTime();
    if (!(length > 0)) continue;
    const rule = parseRecurrenceRule(event.recurrence_rule);
    let index = 0;
    for (const other of startsInRange(first, rule, new Date(start.getTime() - length), through)) {
      const time = other.getTime();
      while (index < proposed.length && proposed[index] + duration <= time) index++;
      if (index === proposed.length || (conflict && time >= Date.parse(conflict.start_at))) break;
      if (proposed[index] < time + length) {
        conflict = atTime(event, other, length);
        break;
      }
    }
  }
  return conflict;
}
