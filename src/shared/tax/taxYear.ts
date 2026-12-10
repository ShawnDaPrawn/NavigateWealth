/**
 * The tax year's figures, in one place.
 *
 * Every FNA and every calculator reads the tables from here, so the Budget is
 * applied once. After a Budget:
 *
 *  1. Change the figures below and `label` / `endsOn`.
 *  2. Run the suite. `taxYear.test.ts` checks the table against itself (each
 *     bracket's base is the tax on the bracket below it) and against the two
 *     copies that cannot import this file because they ship inside the Edge
 *     Function, which is at its size limit (docs/STATUS.md, "Standing
 *     constraints"): the names of those copies are in that test.
 *
 * Where the figures come from (checked 10 December 2026): the SARS Budget Tax
 * Guide 2026 and the SARS rate pages (sars.gov.za/tax-rates), which agree with
 * the Rates and Monetary Amounts Bill [B34-2026]. Each block names its page.
 *
 * Pure data: no imports, no clock. Nothing under `src/supabase/functions`
 * imports this module.
 */

export interface TaxBracket {
  /** Taxable income at which the bracket starts. */
  threshold: number;
  /** Tax on the income below `threshold`. */
  base: number;
  /** Rate on the income above `threshold`. */
  rate: number;
}

export const TAX_YEAR = {
  /** Year of assessment 1 March 2026 to 28 February 2027. */
  label: '2026/27',
  /** Ages for rebates and exemptions are taken on this day. */
  endsOn: '28 February 2027',

  /** sars.gov.za/tax-rates/income-tax/rates-of-tax-for-individuals */
  incomeTax: {
    brackets: [
      { threshold: 0, base: 0, rate: 0.18 },
      { threshold: 245_100, base: 44_118, rate: 0.26 },
      { threshold: 383_100, base: 79_998, rate: 0.31 },
      { threshold: 530_200, base: 125_599, rate: 0.36 },
      { threshold: 695_800, base: 185_215, rate: 0.39 },
      { threshold: 887_000, base: 259_783, rate: 0.41 },
      { threshold: 1_878_600, base: 666_339, rate: 0.45 },
    ] as ReadonlyArray<TaxBracket>,
    /** Primary for everyone, secondary from 65, tertiary from 75. */
    rebates: { primary: 17_820, secondary: 9_765, tertiary: 3_249 },
  },

  /** Local interest exempt each year. sars.gov.za/tax-rates/income-tax/interest-and-dividends */
  interestExemption: { under65: 23_800, from65: 34_500 },

  /** Withheld from local dividends paid to individuals and trusts. */
  dividendsTaxRate: 0.2,
  /**
   * The share of a foreign dividend that is exempt (s10B(3)): 25/45, which
   * caps the tax on it at 20% for a taxpayer on the top marginal rate.
   */
  foreignDividendExemptRatio: 25 / 45,

  /** s11F: pension, provident and retirement annuity contributions together. */
  retirementFundDeduction: { rate: 0.275, annualCap: 430_000 },

  /** sars.gov.za/types-of-tax/personal-income-tax/tax-free-investments */
  taxFreeSavings: { annualLimit: 46_000, lifetimeLimit: 500_000, excessPenaltyRate: 0.4 },

  /** sars.gov.za/tax-rates/income-tax/capital-gains-tax-cgt */
  capitalGains: {
    annualExclusion: 50_000,
    /** Annual exclusion in the year of death (Eighth Schedule para 5(2)). */
    deathExclusion: 440_000,
    primaryResidenceExclusion: 3_000_000,
    inclusionRate: { individual: 0.4, company: 0.8, trust: 0.8 },
  },

  /** sars.gov.za/tax-rates/medical-tax-credit-rates */
  medical: {
    /** s6A medical scheme fees credit, per month. */
    schemeCredit: { mainMember: 376, firstDependant: 376, additionalDependant: 254 },
    /** s6B additional medical expenses credit. */
    additionalCredit: {
      rateUnder65: 0.25,
      rateFrom65OrDisabled: 0.333,
      /** Contributions above this multiple of the s6A credit count. */
      contributionMultipleUnder65: 4,
      contributionMultipleFrom65OrDisabled: 3,
      /** Under 65: only the excess over this share of taxable income. */
      taxableIncomeThreshold: 0.075,
    },
  },

  /** Tax inside an individual-policyholder endowment. */
  endowmentWrapperRate: 0.3,
  companyTaxRate: 0.27,
  /** Trusts other than special trusts: a flat rate on every rand. */
  trustTaxRate: 0.45,

  /**
   * Unemployment Insurance Fund: the employee's share, on pay up to the
   * ceiling. sars.gov.za/types-of-tax/unemployment-insurance-fund
   */
  uif: { employeeRate: 0.01, monthlyCeiling: 17_712 },
} as const;
