/**
 * Event form helpers
 *
 * Pure date/time and recurrence logic for EventFormModal, kept out of the
 * component so it can be unit-tested without rendering.
 *
 * The form models "when" as date + start time + duration rather than two raw
 * datetime-local inputs: the adviser picks a day, a start slot and how long the
 * meeting runs, and the end time follows.
 */

import { addMinutes, differenceInMinutes, format, isValid, set, startOfDay } from 'date-fns';
import type { CalendarEvent, LocationType } from '../types';

// ============================================================================
// TIME SLOTS & DURATIONS
// ============================================================================

/** Minutes between selectable start times. */
export const TIME_STEP_MINUTES = 15;

/** Durations offered in the duration picker, in minutes. */
export const DURATION_OPTIONS: readonly number[] = [15, 30, 45, 60, 90, 120, 180, 240];

/** Business hours used for the "outside business hours" hint. */
export const BUSINESS_HOURS = { start: 8, end: 18 } as const;

/**
 * Every `HH:mm` slot of the day at TIME_STEP_MINUTES intervals. When `extra`
 * is a time that does not fall on a slot (an event created elsewhere at 09:20)
 * it is inserted in order so the select can still show the real value.
 */
export function buildTimeOptions(extra?: string): string[] {
  const slots: string[] = [];
  for (let m = 0; m < 24 * 60; m += TIME_STEP_MINUTES) {
    slots.push(minutesToTime(m));
  }
  if (extra && /^\d{2}:\d{2}$/.test(extra) && !slots.includes(extra)) {
    slots.push(extra);
    slots.sort();
  }
  return slots;
}

/**
 * Duration options plus the current value when it is non-standard, so editing
 * a 70-minute event does not silently change it.
 */
export function buildDurationOptions(current?: number): number[] {
  const options = [...DURATION_OPTIONS];
  if (current && current > 0 && !options.includes(current)) {
    options.push(current);
    options.sort((a, b) => a - b);
  }
  return options;
}

function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60) % 24;
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** "45 min", "1 hr", "1 hr 30 min", "2 hrs". */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const hourLabel = `${hours} ${hours === 1 ? 'hr' : 'hrs'}`;
  return rest === 0 ? hourLabel : `${hourLabel} ${rest} min`;
}

/** "18:30" → "6:30 PM" for display beside the 24-hour select value. */
export function formatTimeLabel(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const d = set(new Date(2000, 0, 1), { hours: h, minutes: m, seconds: 0, milliseconds: 0 });
  return format(d, 'h:mm a');
}

// ============================================================================
// COMBINING & SPLITTING
// ============================================================================

/** Local date + `HH:mm` → Date. */
export function combineDateAndTime(date: Date, time: string): Date {
  const [h, m] = time.split(':').map(Number);
  return set(startOfDay(date), { hours: h || 0, minutes: m || 0, seconds: 0, milliseconds: 0 });
}

export function computeEndAt(start: Date, durationMinutes: number): Date {
  return addMinutes(start, durationMinutes);
}

export interface EventTimeParts {
  date: Date;
  time: string;
  durationMinutes: number;
}

/**
 * Split stored ISO timestamps back into the form's date / time / duration.
 * Falls back to a sensible default when the stored values are unreadable.
 */
export function splitEventTimes(startIso: string, endIso: string): EventTimeParts {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (!isValid(start) || !isValid(end)) {
    return { ...defaultStart(), durationMinutes: 60 };
  }
  const duration = end > start ? Math.max(1, differenceInMinutes(end, start)) : TIME_STEP_MINUTES;
  return { date: startOfDay(start), time: format(start, 'HH:mm'), durationMinutes: duration };
}

/** Preserve stored precision (and the original UTC offset during a clock
 * change) when an edit leaves the minute-resolution controls unchanged. */
export function eventInterval(
  parts: EventTimeParts,
  event?: Pick<CalendarEvent, 'start_at' | 'end_at'> | null,
) {
  const startAt = combineDateAndTime(parts.date, parts.time);
  if (event && Date.parse(event.end_at) > Date.parse(event.start_at)) {
    const saved = splitEventTimes(event.start_at, event.end_at);
    if (
      saved.date.getTime() === startOfDay(parts.date).getTime() &&
      saved.time === parts.time &&
      saved.durationMinutes === parts.durationMinutes
    )
      return { startAt: new Date(event.start_at), endAt: new Date(event.end_at) };
  }
  return { startAt, endAt: computeEndAt(startAt, parts.durationMinutes) };
}

/** The next quarter-hour from `now`, as the default for a new event. */
export function defaultStart(now: Date = new Date()): { date: Date; time: string } {
  const rounded = addMinutes(
    startOfDay(now),
    Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / TIME_STEP_MINUTES) * TIME_STEP_MINUTES,
  );
  return { date: startOfDay(rounded), time: format(rounded, 'HH:mm') };
}

// ============================================================================
// CHECKS
// ============================================================================

/** Weekend, or starts before 08:00, or ends after 18:00. */
export function isOutsideBusinessHours(start: Date, end: Date): boolean {
  const day = start.getDay();
  if (day === 0 || day === 6) return true;
  if (start.getHours() < BUSINESS_HOURS.start) return true;
  if (end.getHours() > BUSINESS_HOURS.end) return true;
  if (end.getHours() === BUSINESS_HOURS.end && end.getMinutes() > 0) return true;
  return false;
}

/** Accepts a meeting link only when it is an absolute http(s) URL. */
export function isValidMeetingLink(link: string): boolean {
  try {
    const url = new URL(link);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

// ============================================================================
// LOCATION
// ============================================================================

/** Location types the form offers. `virtual` (a legacy alias) maps to video. */
export type FormLocationType = Exclude<LocationType, 'virtual'>;

export function normaliseLocationType(type: LocationType | null | undefined): FormLocationType {
  if (type === 'virtual') return 'video';
  return type ?? 'in_person';
}

// ============================================================================
// RECURRENCE
// ============================================================================

export {
  buildRecurrenceRule,
  DEFAULT_RECURRENCE,
  findConflict,
  FREQUENCY_UNIT,
  MAX_RECURRENCE_YEARS,
  parseRecurrenceRule,
  recurrenceError,
  type RecurrenceFrequency,
  type RecurrenceState,
} from '../recurrence';
