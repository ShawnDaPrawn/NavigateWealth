/**
 * The tax year's figures, in one place.
 *
 * Every FNA, every calculator and the public service pages read the tables
 * from here, so the Budget is applied once. After a Budget:
 *
 *  1. Change the figures below, `label` and `TAX_YEAR_END` in taxPeriod.ts.
 *  2. Run the suite. `taxYear.test.ts` checks the table against itself (each
 *     bracket's base is the tax on the bracket below it) and against the two
 *     copies that cannot import this file because they ship inside the Edge
 *     Function, which is at its size limit (docs/STATUS.md, "Standing
 *     constraints"): the names of those copies are in that test.
 *  3. Reword the FAQ answers that `serviceFigures.test.tsx` names: they are
 *     JSON (`src/components/seo/faqs.json`) and cannot read this table.
 *
 * Where the figures come from (checked 10 December 2026): the SARS Budget Tax
 * Guide 2026 and the SARS rate pages (sars.gov.za/tax-rates), which agree with
 * the Rates and Monetary Amounts Bill [B34-2026]. Each block names its page.
 *
 * Uses only the fixed tax period, never the system clock. Nothing under `src/supabase/functions`
 * imports this module.
 */

import { TAX_YEAR_END } from './taxPeriod.ts';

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
  endsOn: new Date(TAX_YEAR_END).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }),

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

  /**
   * Lump sums from retirement funds. Each table is applied to the lump sums
   * of a lifetime added together, and the tax already worked on the earlier
   * ones is taken off. sars.gov.za/tax-rates/income-tax/retirement-lump-sum-benefits
   */
  retirementLumpSums: {
    /** On retirement, death or retrenchment. */
    retirementTable: [
      { threshold: 0, base: 0, rate: 0 },
      { threshold: 550_000, base: 0, rate: 0.18 },
      { threshold: 770_000, base: 39_600, rate: 0.27 },
      { threshold: 1_155_000, base: 143_550, rate: 0.36 },
    ] as ReadonlyArray<TaxBracket>,
    /** On resignation, and on a withdrawal before retirement. */
    withdrawalTable: [
      { threshold: 0, base: 0, rate: 0 },
      { threshold: 27_500, base: 0, rate: 0.18 },
      { threshold: 726_000, base: 125_730, rate: 0.27 },
      { threshold: 1_089_000, base: 223_740, rate: 0.36 },
    ] as ReadonlyArray<TaxBracket>,
    /** The most of a fund that can be taken in cash at retirement. */
    maxCashShare: 1 / 3,
    /** A fund worth this or less can be taken wholly in cash. */
    deMinimis: 360_000,
  },

  /** Living annuity: the yearly income as a share of the capital. */
  livingAnnuity: { minDrawdown: 0.025, maxDrawdown: 0.175, commutationThreshold: 150_000 },

  /**
   * Two-pot system (from 1 September 2024): the share of each contribution
   * that goes to the savings pot, and the least that can be withdrawn from it,
   * once in a tax year, taxed as income.
   */
  twoPot: { savingsShare: 1 / 3, minWithdrawal: 2_000 },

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

  /** sars.gov.za/tax-rates/donations-tax */
  donationsTax: {
    rate: 0.2,
    /** On cumulative taxable donations since 1 March 2018 above this. */
    higherRate: 0.25,
    higherRateAbove: 30_000_000,
    /** s56(2)(b): a natural person's donations each year. */
    annualExemption: 150_000,
    /** s56(2)(a): casual gifts by a company or a trust each year. */
    casualGiftExemption: 20_000,
  },

  /** Estate Duty Act. sars.gov.za/tax-rates/estate-duty */
  estateDuty: {
    rate: 0.2,
    /** On the dutiable amount above this. */
    higherRate: 0.25,
    higherRateAbove: 30_000_000,
    /** s4A. A surviving spouse's estate adds what the first estate left unused. */
    abatement: 3_500_000,
  },

  /**
   * Transfer duty on the value of a property, paid by the buyer. Each band is
   * `base` plus `rate` on the value above the band before it.
   * sars.gov.za/tax-rates/transfer-duty
   */
  transferDuty: [
    { upTo: 1_210_000, base: 0, rate: 0 },
    { upTo: 1_663_800, base: 0, rate: 0.03 },
    { upTo: 2_329_300, base: 13_614, rate: 0.06 },
    { upTo: 2_994_800, base: 53_544, rate: 0.08 },
    { upTo: 13_310_000, base: 106_784, rate: 0.11 },
    { upTo: null, base: 1_241_456, rate: 0.13 },
  ],

  /** Value-added tax, added to an executor's or a conveyancer's fee. */
  vatRate: 0.15,

  /**
   * The official rate of interest on a rand loan: the repo rate plus one
   * percentage point (8.25% from 1 October 2026). SARS interest rate table 3.
   */
  officialInterestRate: 0.0825,

  /** Fourth Schedule. sars.gov.za/types-of-tax/provisional-tax */
  provisionalTax: {
    /**
     * No provisional tax where interest, dividends, rent and remuneration
     * from an unregistered employer together stay at or under this, and the
     * person carries on no business.
     */
    passiveIncomeExemption: 30_000,
    /** Above this actual taxable income the stricter accuracy test applies. */
    largeTaxpayerAbove: 1_000_000,
    /** The second estimate must reach this share of actual taxable income. */
    accuracy: { standard: 0.9, large: 0.8 },
    underestimationPenaltyRate: 0.2,
    latePaymentPenaltyRate: 0.1,
  },

  /**
   * Travel allowance: the deemed cost of a vehicle by its value including
   * VAT (Government Notice 7182, Gazette 54228, 27 February 2026). `upTo` is
   * the top of each band; the last band has none. Fuel and maintenance are
   * rand a kilometre.
   */
  travel: {
    costTable: [
      { upTo: 115_000, fixed: 38_344, fuel: 1.329, maintenance: 0.491 },
      { upTo: 230_000, fixed: 68_487, fuel: 1.484, maintenance: 0.614 },
      { upTo: 345_000, fixed: 98_689, fuel: 1.612, maintenance: 0.678 },
      { upTo: 460_000, fixed: 125_393, fuel: 1.734, maintenance: 0.74 },
      { upTo: 575_000, fixed: 152_097, fuel: 1.855, maintenance: 0.869 },
      { upTo: 690_000, fixed: 180_078, fuel: 2.128, maintenance: 1.02 },
      { upTo: 805_000, fixed: 208_106, fuel: 2.165, maintenance: 1.145 },
      { upTo: null, fixed: 237_679, fuel: 2.201, maintenance: 1.269 },
    ] as ReadonlyArray<{ upTo: number | null; fixed: number; fuel: number; maintenance: number }>,
    /** Reimbursement at or under this rate a kilometre is not taxed. */
    simplifiedRatePerKm: 4.95,
    /** The share of an allowance or a company-car benefit PAYE is withheld on. */
    payeInclusion: 0.8,
    /** Where at least 80% of the use is for business. */
    payeInclusionMostlyBusiness: 0.2,
    /** Company car: the monthly benefit as a share of the car's value. */
    companyCarMonthlyRate: 0.035,
    /** Where the car was bought with a maintenance plan. */
    companyCarMonthlyRateWithPlan: 0.0325,
  },

  /**
   * Exchange control, per adult for a calendar year: the single discretionary
   * allowance, which needs no tax clearance (R2 million from 8 April 2026,
   * SARB Exchange Control Circular 6/2026), and the foreign investment
   * allowance, which needs a SARS tax compliance PIN.
   */
  exchangeControl: {
    singleDiscretionaryAllowance: 2_000_000,
    foreignInvestmentAllowance: 10_000_000,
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
