/**
 * The calendar day Compliance counts in.
 *
 * Compliance dates are South African dates. A review due on 17 December is
 * overdue from midnight in Johannesburg, whatever clock is asking: the Edge
 * Function runs on UTC, two hours behind, and a browser can be anywhere. Every
 * "today" in Compliance, on the server and in the browser, comes from here, so
 * the overview, the client's Compliance tab and the nightly digest agree,
 * including between midnight and 02:00.
 */

const SA_DAY = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Johannesburg',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today in South Africa as YYYY-MM-DD. */
export function saToday(now: Date = new Date()): string {
  // Assembled from the parts: the order a locale prints them in can change
  // between ICU versions, the parts cannot.
  const parts = SA_DAY.formatToParts(now);
  const part = (type: 'year' | 'month' | 'day') => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** The South African day of a moment. A value that is a day already stays as it is. */
export function saDate(value: string): string {
  const moment = new Date(value);
  return value.length <= 10 || Number.isNaN(moment.getTime())
    ? value.slice(0, 10)
    : saToday(moment);
}

/** The South African date `days` calendar days from today (negative for earlier). */
export function saDayPlus(days: number, now: Date = new Date()): string {
  const [year, month, day] = saToday(now).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Whole days from today in South Africa to a date. Negative when it has passed. */
export function daysUntil(date: string, from = saToday()): number {
  const a = Date.parse(from.slice(0, 10) + 'T00:00:00Z');
  const b = Date.parse(date.slice(0, 10) + 'T00:00:00Z');
  return Math.round((b - a) / 86_400_000);
}
