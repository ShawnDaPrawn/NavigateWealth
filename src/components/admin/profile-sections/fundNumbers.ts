/**
 * How the Funds band and "Where this money is invested" write their figures.
 */

/** 50%, 40.3%: up to one decimal. */
export const fundShare = (value: number) => `${Number(value.toFixed(1))}%`;
/** 80.6%: always one decimal, so the mix lines up. */
export const mixPercent = (value: number) => `${value.toFixed(1)}%`;
/** 1.48%: a fund's annual cost. */
export const annualCostPercent = (value: number) => `${value.toFixed(2)}%`;

const UNITS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const PRICE = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

/** 12,345.6789 units; a dash when none were captured. */
export const formatFundUnits = (units: number | null | undefined) =>
  units == null ? '–' : UNITS.format(units);
/** R18.4521: a unit price keeps its cents and fractions of a cent. */
export const formatUnitPrice = (price: number | null | undefined) =>
  price == null ? '–' : `R${PRICE.format(price)}`;
