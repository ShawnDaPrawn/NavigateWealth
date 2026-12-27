/** The day and time of a will's dates, e.g. "02 Nov 2026, 10:00". */
export function willTime(value: string): string {
  return new Date(value).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
