/**
 * Estate duty and the costs of winding up an estate, shared by the estate
 * calculators. Pure. The rules are the Estate Planning FNA's, on the same
 * tax-year table, without its asset-by-asset detail.
 */
import { TAX_YEAR } from '../../tax/taxYear.ts';

const E = TAX_YEAR.estateDuty;

/** The executor's tariff the calculators start from, before VAT. */
export const DEFAULT_EXECUTOR_FEE_PERCENT = 3.5;

export interface EstateDuty {
  atLowerRate: number;
  atHigherRate: number;
  total: number;
}

/** Duty on a dutiable amount: 20% up to R30 million, 25% above. */
export function estateDutyOn(dutiableAmount: number): EstateDuty {
  const amount = Math.max(0, dutiableAmount);
  // Whole rands, so a table of the duty adds up as shown.
  const atLowerRate = Math.round(Math.min(amount, E.higherRateAbove) * E.rate);
  const atHigherRate = Math.round(Math.max(0, amount - E.higherRateAbove) * E.higherRate);
  return { atLowerRate, atHigherRate, total: atLowerRate + atHigherRate };
}

/** The executor's fee on the assets the executor administers, with VAT, in whole rands. */
export function executorFee(assets: number, feePercent: number): number {
  return Math.round(Math.max(0, assets) * (feePercent / 100) * (1 + TAX_YEAR.vatRate));
}

export interface EstateInputs {
  /** Assets the executor administers. */
  assets: number;
  /** Life cover that counts as property of the estate but is paid past the executor. */
  policiesToBeneficiaries: number;
  liabilities: number;
  /** Funeral, Master's fees, conveyancing and other costs of winding up. */
  otherCosts: number;
  executorFeePercent: number;
  /** What passes to a surviving spouse (s4(q)) or a public benefit organisation (s4(h)). */
  deductibleBequests: number;
  /** A predeceased spouse's unused abatement. */
  portedAbatement: number;
}

export interface EstateSummary {
  grossEstate: number;
  executorFee: number;
  /** After liabilities and the costs of winding up, before duty. */
  netEstate: number;
  bequestDeduction: number;
  abatement: number;
  dutiable: number;
  duty: EstateDuty;
}

export function summariseEstate(input: EstateInputs): EstateSummary {
  const grossEstate = input.assets + input.policiesToBeneficiaries;
  const fee = executorFee(input.assets, input.executorFeePercent);
  const netEstate = grossEstate - input.liabilities - input.otherCosts - fee;
  const bequestDeduction = Math.min(Math.max(0, netEstate), Math.max(0, input.deductibleBequests));
  const abatement = E.abatement + Math.min(Math.max(0, input.portedAbatement), E.abatement);
  const dutiable = Math.max(0, netEstate - bequestDeduction - abatement);
  return {
    grossEstate,
    executorFee: fee,
    netEstate,
    bequestDeduction,
    abatement,
    dutiable,
    duty: estateDutyOn(dutiable),
  };
}
