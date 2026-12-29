/** How often an automatic article pipeline can run by itself, in hours; 0 is never. */
export const INTERVAL_HOURS = [0, 6, 12, 24, 48, 72, 168, 336];

/** The words after "every": 24 hours are a "day", 336 are "2 weeks". */
export function formatIntervalHours(hours: number): string {
  if (hours <= 1) return 'hour';
  if (hours < 24) return `${hours} hours`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'day';
  if (days === 7) return 'week';
  if (days === 14) return '2 weeks';
  if (days === 30) return 'month';
  return `${days} days`;
}
