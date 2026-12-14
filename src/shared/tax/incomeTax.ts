/**
 * Income tax for an individual, from the tax year's table. Pure.
 *
 * The Tax Planning FNA and the tax calculators both call these, so the tax on
 * an income is one calculation wherever it is shown.
 */
import { TAX_YEAR, type TaxBracket } from './taxYear.ts';

function bracketFor(taxableIncome: number): TaxBracket {
  const brackets = TAX_YEAR.incomeTax.brackets;
  let found = brackets[0];
  for (const bracket of brackets) {
    if (taxableIncome >= bracket.threshold) found = bracket;
  }
  return found;
}

/** Tax on the tables, before rebates and credits. */
export function taxBeforeRebates(taxableIncome: number): number {
  if (!(taxableIncome > 0)) return 0;
  const bracket = bracketFor(taxableIncome);
  return bracket.base + (taxableIncome - bracket.threshold) * bracket.rate;
}

/** The rate on the next rand of taxable income. */
export function marginalRate(taxableIncome: number): number {
  return bracketFor(Math.max(0, taxableIncome)).rate;
}

export interface Rebates {
  primary: number;
  secondary: number;
  tertiary: number;
  total: number;
}

/** Rebates for an age on the last day of the tax year. */
export function rebatesForAge(age: number): Rebates {
  const r = TAX_YEAR.incomeTax.rebates;
  const secondary = age >= 65 ? r.secondary : 0;
  const tertiary = age >= 75 ? r.tertiary : 0;
  return { primary: r.primary, secondary, tertiary, total: r.primary + secondary + tertiary };
}

/** The taxable income below which no tax is payable at this age. */
export function taxThreshold(age: number): number {
  return rebatesForAge(age).total / TAX_YEAR.incomeTax.brackets[0].rate;
}

/**
 * Tax for the year after rebates and credits. Rebates and credits reduce tax
 * to nothing but never below it.
 */
export function normalTax(taxableIncome: number, age: number, credits = 0): number {
  return Math.max(0, taxBeforeRebates(taxableIncome) - rebatesForAge(age).total - credits);
}

/** The interest exemption for an age on the last day of the tax year. */
export function interestExemptionForAge(age: number): number {
  return age >= 65 ? TAX_YEAR.interestExemption.from65 : TAX_YEAR.interestExemption.under65;
}

/**
 * The s6A medical scheme fees credit for a year: the main member, the first
 * dependant, then each further dependant. `members` counts everyone on the
 * scheme, the main member included.
 */
export function medicalSchemeCredit(members: number, months = 12): number {
  if (!(members > 0)) return 0;
  const c = TAX_YEAR.medical.schemeCredit;
  let monthly = c.mainMember;
  if (members >= 2) monthly += c.firstDependant;
  if (members > 2) monthly += (members - 2) * c.additionalDependant;
  return monthly * months;
}

/**
 * The s6B additional medical expenses credit for a year.
 *
 * Aged 65 or older, or the taxpayer, spouse or child has a disability:
 *   33.3% × [(contributions − 3 × s6A credit) + out-of-pocket expenses]
 * Under 65 with no disability:
 *   25% × [(contributions − 4 × s6A credit) + out-of-pocket expenses
 *          − 7.5% × taxable income]
 * The excess contributions are floored at zero, and so is the credit.
 */
export function additionalMedicalCredit(input: {
  age: number;
  hasDisability: boolean;
  /** Scheme contributions the taxpayer paid in the year. */
  contributions: number;
  /** Qualifying expenses not recovered from the scheme. */
  outOfPocket: number;
  /** The s6A credit for the same year. */
  schemeCredit: number;
  taxableIncome: number;
}): number {
  const a = TAX_YEAR.medical.additionalCredit;
  const contributions = Math.max(0, input.contributions);
  const outOfPocket = Math.max(0, input.outOfPocket);
  if (contributions === 0 && outOfPocket === 0) return 0;

  if (input.age >= 65 || input.hasDisability) {
    const excess = Math.max(
      0,
      contributions - a.contributionMultipleFrom65OrDisabled * input.schemeCredit,
    );
    return a.rateFrom65OrDisabled * (excess + outOfPocket);
  }
  const excess = Math.max(0, contributions - a.contributionMultipleUnder65 * input.schemeCredit);
  const qualifying =
    excess + outOfPocket - a.taxableIncomeThreshold * Math.max(0, input.taxableIncome);
  return a.rateUnder65 * Math.max(0, qualifying);
}

/**
 * The most that can be deducted for retirement fund contributions in a year:
 * 27.5% of the greater of remuneration and taxable income (before the
 * deduction, excluding taxable capital gains), up to the annual cap.
 */
export function retirementDeductionLimit(remuneration: number, taxableIncome: number): number {
  const d = TAX_YEAR.retirementFundDeduction;
  return Math.min(Math.max(0, Math.max(remuneration, taxableIncome) * d.rate), d.annualCap);
}
