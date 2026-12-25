/** Display a percentage without rounding an unmet target up to 100%
 * or a small positive difference down to zero. Verdicts use raw amounts. */
export function targetProgress(percent: number): number | string {
  const rounded = Math.round(percent * 10) / 10;
  if (percent > 0 && rounded === 0) return 'under 0.1';
  if (percent < 100 && rounded === 100) return 'over 99.9';
  return rounded;
}
