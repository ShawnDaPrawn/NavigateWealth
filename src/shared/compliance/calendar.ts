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

/** Convert an instant without shifting a stored calendar date or inventing a missing one. */
export function saDate(value: string): string {
  if (!value || value.length === 10) return value;
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) ? saToday(instant) : '';
}

/** The South African date `days` calendar days from today (negative for earlier). */
export function saDayPlus(days: number, now: Date = new Date()): string {
  const [year, month, day] = saToday(now).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Whole local calendar days since the screening list's YYYY-MM-DD version. */
export function screeningListDays(versionDate: string, today = saToday()): number {
  const midnight = (day: string) => Date.parse(day.slice(0, 10) + 'T00:00:00Z');
  return Math.max(0, (midnight(today) - midnight(versionDate)) / 86_400_000);
}
