/**
 * Days in the report exports are South African days. The server's clock is
 * UTC, two hours behind, so until 02:00 its own day is still yesterday.
 */
import type { DateRange } from './reporting-types.ts';

/** The day of a record as an export prints it, such as 2026/02/28. */
export function exportDay(moment: string): string {
  if (!moment) return '';
  return new Date(moment).toLocaleDateString('en-ZA', { timeZone: 'Africa/Johannesburg' });
}

/** Whether a record falls on one of the chosen days, both ends included. */
export function inDateRange(moment: Date, range?: DateRange): boolean {
  if (range?.startDate && moment < new Date(`${range.startDate}T00:00:00+02:00`)) return false;
  return !(range?.endDate && moment > new Date(`${range.endDate}T23:59:59.999+02:00`));
}
