/**
 * The statutory figures the public service pages quote.
 *
 * Until December 2026 each page carried its own typed-in copy, and the pages
 * went on quoting the 2025/26 limits (a R36,000 tax-free savings limit, a
 * R350,000 retirement deduction cap) nine months after the Budget changed
 * them. They are read from the tax-year table instead, so a Budget is applied
 * once, in `src/shared/tax/taxYear.ts`.
 *
 * The FAQ answers live in `src/components/seo/faqs.json`, which the SEO build
 * script also reads and which therefore cannot import this.
 * `__tests__/serviceFigures.test.ts` holds those answers to the same table.
 */
import { formatNumber } from '../../shared/formatting/format';
import { TAX_YEAR } from '../../shared/tax/taxYear';

/** R46,000 */
export function rand(amount: number): string {
  return `R${formatNumber(amount)}`;
}

/** R2 million, R3.5 million */
export function randMillions(amount: number): string {
  return `R${formatNumber(Number((amount / 1_000_000).toFixed(2)))} million`;
}

/** 0.275 -> 27.5% */
export function percent(rate: number): string {
  return `${Number((rate * 100).toFixed(2))}%`;
}

const { taxFreeSavings, retirementFundDeduction, livingAnnuity, capitalGains } = TAX_YEAR;

export const SERVICE_FIGURES = {
  tfsaAnnualLimit: rand(taxFreeSavings.annualLimit),
  tfsaLifetimeLimit: rand(taxFreeSavings.lifetimeLimit),
  tfsaExcessPenalty: percent(taxFreeSavings.excessPenaltyRate),

  retirementDeductionRate: percent(retirementFundDeduction.rate),
  retirementDeductionCap: rand(retirementFundDeduction.annualCap),

  livingAnnuityMinDrawdown: percent(livingAnnuity.minDrawdown),
  livingAnnuityMaxDrawdown: percent(livingAnnuity.maxDrawdown),

  /** Income inside an individual's endowment is taxed at this flat rate. */
  endowmentIncomeRate: percent(TAX_YEAR.endowmentWrapperRate),
  /** And capital gains at that rate on the included share. */
  endowmentCapitalGainsRate: percent(
    TAX_YEAR.endowmentWrapperRate * capitalGains.inclusionRate.individual,
  ),

  offshoreDiscretionaryAllowance: randMillions(
    TAX_YEAR.exchangeControl.singleDiscretionaryAllowance,
  ),
  offshoreInvestmentAllowance: randMillions(TAX_YEAR.exchangeControl.foreignInvestmentAllowance),

  donationsExemption: rand(TAX_YEAR.donationsTax.annualExemption),
  medicalCreditMainMember: rand(TAX_YEAR.medical.schemeCredit.mainMember),
} as const;

/**
 * What the portal tells a client who may have retirement deduction to spare.
 * It names the rule, not an amount left over: the limit depends on income,
 * which these screens do not have.
 */
export function retirementDeductionNote(annualContribution: number): string {
  const { rate, annualCap } = retirementFundDeduction;
  return (
    `You contribute about ${rand(Math.round(annualContribution))} a year. You can deduct up to ` +
    `${percent(rate)} of your income, to a maximum of ${rand(annualCap)} a year, ` +
    'so you may be able to save more tax.'
  );
}
