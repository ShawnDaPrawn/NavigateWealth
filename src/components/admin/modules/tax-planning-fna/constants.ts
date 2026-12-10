/**
 * Tax Planning FNA Constants
 * Extracted from types.ts for module structure alignment (Phase 5)
 */

import { TAX_YEAR } from '../../../../shared/tax/taxYear';
import { formatCurrencyWhole } from '../../../../utils/currencyFormatter';
import { buildFNAWizardSteps } from '../fna';

// ==================== WIZARD STEPS ====================

/**
 * The shared four-step FNA flow with this wizard's step descriptions. Step
 * titles and order come from the fna module and are the same in every wizard.
 */
export const WIZARD_STEPS = buildFNAWizardSteps({
  1: 'Confirm client profile and income streams',
  2: 'Deterministic tax projection engine',
  3: 'Scenario modelling and overrides',
  4: 'Generate recommendations and advice',
});

// ==================== TAX CONSTANTS ====================

const T = TAX_YEAR;

/**
 * "R430,000 / 27.5%", as the input form words the retirement fund limit. The
 * percentage is rounded here because 0.275 * 100 is 27.500000000000004.
 */
export const RETIREMENT_FUND_LIMIT_TEXT = `${formatCurrencyWhole(
  T.retirementFundDeduction.annualCap,
)} / ${Number((T.retirementFundDeduction.rate * 100).toFixed(2))}%`;

/**
 * The tax year's figures under the names this module has always used. The
 * figures themselves live in `src/shared/tax/taxYear.ts`, which the
 * calculators read too: change them there, once, after a Budget.
 */
export const TAX_YEAR_2026_2027 = {
  INTEREST_EXEMPTION_UNDER_65: T.interestExemption.under65,
  INTEREST_EXEMPTION_OVER_65: T.interestExemption.from65,
  RA_DEDUCTION_RATE: T.retirementFundDeduction.rate,
  RA_ANNUAL_CAP: T.retirementFundDeduction.annualCap,
  TFSA_ANNUAL_LIMIT: T.taxFreeSavings.annualLimit,
  TFSA_LIFETIME_LIMIT: T.taxFreeSavings.lifetimeLimit,
  CGT_ANNUAL_EXCLUSION: T.capitalGains.annualExclusion,
  CGT_INCLUSION_RATE_INDIVIDUAL: T.capitalGains.inclusionRate.individual,
  PRIMARY_RESIDENCE_EXCLUSION: T.capitalGains.primaryResidenceExclusion,
  DIVIDEND_WITHHOLDING_RATE: T.dividendsTaxRate,
  // Medical credits (monthly per member)
  MEDICAL_CREDIT_MAIN: T.medical.schemeCredit.mainMember,
  MEDICAL_CREDIT_FIRST_DEP: T.medical.schemeCredit.firstDependant,
  MEDICAL_CREDIT_ADDITIONAL: T.medical.schemeCredit.additionalDependant,
  // Section 6B additional medical expenses tax credit
  S6B_RATE_UNDER_65: T.medical.additionalCredit.rateUnder65,
  S6B_RATE_65_OR_DISABLED: T.medical.additionalCredit.rateFrom65OrDisabled,
  S6B_CONTRIBUTION_MULTIPLE_UNDER_65: T.medical.additionalCredit.contributionMultipleUnder65,
  S6B_CONTRIBUTION_MULTIPLE_65_OR_DISABLED:
    T.medical.additionalCredit.contributionMultipleFrom65OrDisabled,
  S6B_TAXABLE_INCOME_THRESHOLD: T.medical.additionalCredit.taxableIncomeThreshold,
  // Tax inside an individual-policyholder endowment wrapper
  ENDOWMENT_WRAPPER_RATE: T.endowmentWrapperRate,
};
