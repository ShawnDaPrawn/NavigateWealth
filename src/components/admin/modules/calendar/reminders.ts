import type { CalendarEvent } from './types';

/** Task deadlines and annual reminders use placeholder times, never booked slots. */
export function isSystemEvent(event: CalendarEvent | null | undefined): boolean {
  if (!event) return false;
  return (
    event.id.startsWith('renewal-') ||
    event.id.startsWith('birthday-') ||
    event.id.startsWith('task-')
  );
}

/** The calendar spans adjacent years. A PDF can request any other year too. */
export function reminderYears(year: number, exportYear?: number): number[] {
  const years = [year - 1, year, year + 1];
  if (exportYear !== undefined && !years.includes(exportYear)) years.push(exportYear);
  return years;
}
