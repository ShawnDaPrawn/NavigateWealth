/** The wizard supplies calendar dates. Preserve the written day for older ISO timestamps. */
export function parseDate(value: string | undefined): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) return null;
  const day = value.slice(0, 10);
  if (value.length > 10 && !Number.isFinite(Date.parse(value))) return null;
  const date = new Date(day);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? date : null;
}

export function validPaymentDate(value: string | undefined): boolean {
  return parseDate(value) !== null;
}

/** Whole months from `from` to `to` (negative when `to` is earlier). */
export function wholeMonthsBetween(from: Date, to: Date): number {
  const months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (months > 0 && to.getUTCDate() < from.getUTCDate()) return months - 1;
  if (months < 0 && to.getUTCDate() > from.getUTCDate()) return months + 1;
  return months;
}

/** Months to the goal: to the target date when held, else to the target year. */
export function goalHorizonMonths(
  goal: { targetDate?: string; targetYear: number },
  now: Date,
): number {
  const targetDate = parseDate(goal.targetDate);
  if (targetDate) return wholeMonthsBetween(now, targetDate);
  return (Number(goal.targetYear) - now.getUTCFullYear()) * 12;
}

/** Whole months set the growth period. Eligibility instead depends on the actual day. */
export function paymentTiming(
  expectedDate: string,
  targetDate: Date | null,
  targetYear: number,
  now: Date,
) {
  // The shared input check rejects missing dates before projecting any payment.
  const arrival = parseDate(expectedDate);
  if (!arrival) throw new Error('Enter a valid expected payment date.');
  const start = arrival > now ? arrival : now;
  return {
    arrivesAfterGoal: targetDate ? arrival > targetDate : arrival.getUTCFullYear() > targetYear,
    monthsFromLumpToGoal: targetDate
      ? wholeMonthsBetween(start, targetDate)
      : (targetYear - start.getUTCFullYear()) * 12,
  };
}
