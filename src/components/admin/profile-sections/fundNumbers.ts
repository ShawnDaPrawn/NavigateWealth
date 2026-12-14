/**
 * How the Funds band and "Where this money is invested" write their figures.
 */

/** 50%, 40.3%: up to one decimal. */
export const fundShare = (value: number) => `${Number(value.toFixed(1))}%`;
/** 80.6%: always one decimal, so the mix lines up. */
export const mixPercent = (value: number) => `${value.toFixed(1)}%`;
/** 1.48%: a fund's annual cost. */
export const annualCostPercent = (value: number) => `${value.toFixed(2)}%`;
