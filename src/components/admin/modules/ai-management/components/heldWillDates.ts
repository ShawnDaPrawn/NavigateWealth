/** How the held wills say when a will was drafted, and how long it has waited. */

const DAY = new Intl.DateTimeFormat('en-ZA', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Africa/Johannesburg',
});

/** "12 December 2026", in South African time. */
export function draftedOn(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : DAY.format(at);
}

/** "less than a day", "1 day", "3 days". */
export function waitingFor(iso: string, now: number = Date.now()): string {
  const days = Math.floor((now - Date.parse(iso)) / (24 * 60 * 60 * 1000));
  if (!Number.isFinite(days) || days < 1) return 'less than a day';
  return days === 1 ? '1 day' : `${days} days`;
}
