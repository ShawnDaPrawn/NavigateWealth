/**
 * An issue's recent events, in words.
 */

/** The sparkline in words: "5 events in the last 14 days, 3 in the last 24 hours". */
export function describeRecentActivity(daily: number[], events24h: number): string {
  const total = daily.reduce((sum, n) => sum + n, 0);
  return `${total} event${total === 1 ? '' : 's'} in the last ${daily.length} days, ${events24h} in the last 24 hours`;
}
