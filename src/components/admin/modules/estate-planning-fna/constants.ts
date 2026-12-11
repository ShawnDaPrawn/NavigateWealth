/**
 * Estate Planning FNA Constants
 */

import { TAX_YEAR } from '../../../../shared/tax/taxYear';
import { buildFNAWizardSteps } from '../fna';

const TOP_MARGINAL_RATE = TAX_YEAR.incomeTax.brackets[TAX_YEAR.incomeTax.brackets.length - 1].rate;

/**
 * The shared four-step FNA flow with this wizard's step descriptions. Step
 * titles and order come from the fna module and are the same in every wizard.
 */
export const WIZARD_STEPS = buildFNAWizardSteps({
  1: 'Family, will and estate records',
  2: 'Death balance sheet and liquidity',
  3: 'Override cost assumptions if needed',
  4: 'Review and publish the analysis',
});

export const ESTATE_PLANNING_CONSTANTS = {
  // Estate duty and the exclusions on death come from the shared tax-year
  // table (src/shared/tax/taxYear.ts), so a Budget is applied in one place.
  ESTATE_DUTY_RATE: TAX_YEAR.estateDuty.rate, // on the first R30m of the dutiable amount
  ESTATE_DUTY_UPPER_RATE: TAX_YEAR.estateDuty.higherRate, // on the dutiable amount above it
  ESTATE_DUTY_UPPER_RATE_THRESHOLD: TAX_YEAR.estateDuty.higherRateAbove,
  ESTATE_DUTY_ABATEMENT: TAX_YEAR.estateDuty.abatement, // s4A
  /** The most a predeceased spouse's unused s4A abatement can add. */
  MAX_PORTED_ABATEMENT: TAX_YEAR.estateDuty.abatement,

  // Default assumptions
  /** Executor's tariff, excluding VAT. VAT is added on top. */
  DEFAULT_EXECUTOR_FEE_PERCENTAGE: 3.5,
  VAT_RATE: TAX_YEAR.vatRate,
  DEFAULT_CONVEYANCING_FEE_PER_PROPERTY: 50000,
  DEFAULT_MASTER_FEES: 5000,
  DEFAULT_FUNERAL_COSTS: 50000,

  // CGT on death (Eighth Schedule, 2026/2027)
  CGT_INCLUSION_RATE_INDIVIDUAL: TAX_YEAR.capitalGains.inclusionRate.individual,
  /** Annual exclusion in the year of death (para 5(2)). */
  CGT_DEATH_EXCLUSION: TAX_YEAR.capitalGains.deathExclusion,
  /** Primary residence exclusion (para 45), apportioned by interest held. */
  CGT_PRIMARY_RESIDENCE_EXCLUSION: TAX_YEAR.capitalGains.primaryResidenceExclusion,
  /** Marginal rate applied to the taxable gain in the final return. */
  DEFAULT_CGT_MARGINAL_RATE: TOP_MARGINAL_RATE,

  // Liquidity risk thresholds. Any shortfall is at least moderate.
  LIQUIDITY_SHORTFALL_SEVERE_THRESHOLD: 500000,
  /** A shortfall above this share of the liquidity required is severe. */
  LIQUIDITY_SHORTFALL_SEVERE_RATIO: 0.25,
} as const;
