/**
 * Transfer duty on a property bought from a seller who is not a VAT vendor.
 */
import { TAX_YEAR } from './taxYear.ts';

export function transferDutyOn(value: number): number {
  if (!(value > 0)) return 0;
  let from = 0;
  for (const band of TAX_YEAR.transferDuty) {
    if (band.upTo === null || value <= band.upTo) {
      return band.base + (value - from) * band.rate;
    }
    from = band.upTo;
  }
  return 0;
}

/** The value up to which no transfer duty is paid. */
export function transferDutyThreshold(): number {
  return TAX_YEAR.transferDuty[0].upTo;
}
