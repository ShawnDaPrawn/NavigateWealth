/** Dates and times as the office sees them. South Africa keeps UTC+2 all year. */
const DAY_MS = 86_400_000;
const SAST_OFFSET_MS = 2 * 3_600_000;

/** YYYY-MM-DD, in South African time, `days` working days after `from`. */
export function workingDaysAfter(from: Date, days: number): string {
  let at = from.getTime() + SAST_OFFSET_MS;
  let left = days;
  while (left > 0) {
    at += DAY_MS;
    const weekday = new Date(at).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return new Date(at).toISOString().slice(0, 10);
}

/** The South African calendar day as a running number, so two days can be subtracted. */
export function officeDayNumber(at: Date): number {
  return Math.floor((at.getTime() + SAST_OFFSET_MS) / DAY_MS);
}

/** "5 December 2026 at 14:32", in South African time. */
export function officeDateTime(at: Date): string {
  const local = new Date(at.getTime() + SAST_OFFSET_MS);
  const date = local.toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const time = local.toISOString().slice(11, 16);
  return `${date} at ${time}`;
}
