/**
 * Every calculator, built and planned, in one list.
 *
 * `CALCULATORS` run in the shared workspace. `PLANNED_CALCULATORS` is the build list: shown to super admins only, marked
 * "Soon" (GUIDELINES §8.5 rule 8). Move an entry out of it when it is built.
 */
import type { CalculatorDefinition, CalculatorValues, PlannedCalculator } from './types';
import { bondAffordabilityCalculator } from './debt/bondAffordability';
import { bondOrInvestCalculator } from './debt/bondOrInvest';
import { bondRepaymentCalculator } from './debt/bondRepayment';
import { budgetCalculator } from './debt/budget';
import { debtPayoffCalculator } from './debt/debtPayoff';
import { emergencyFundCalculator } from './debt/emergencyFund';
import { rentOrBuyCalculator } from './debt/rentOrBuy';
import { vehicleFinanceCalculator } from './debt/vehicleFinance';
import { businessAssuranceCalculator } from './risk/businessAssurance';
import { capitalGainsTaxCalculator } from './tax/capitalGainsTax';
import { disabilityCoverCalculator } from './risk/disabilityCover';
import { donationsTaxCalculator } from './tax/donationsTax';
import { estateDutyCalculator } from './estate/estateDuty';
import { estateLiquidityCalculator } from './estate/estateLiquidity';
import { funeralCoverCalculator } from './risk/funeralCover';
import { incomeTaxCalculator } from './tax/incomeTax';
import { investmentIncomeTaxCalculator } from './tax/investmentIncomeTax';
import { medicalCreditsCalculator } from './tax/medicalCredits';
import { provisionalTaxCalculator } from './tax/provisionalTax';
import { travelAllowanceCalculator } from './tax/travelAllowance';
import { trustComparisonCalculator } from './estate/trustComparison';
import { inflationCalculator } from './utilities/inflation';
import { lifeCoverCalculator } from './risk/lifeCover';
import { retirementPlannerCalculator } from './retirement/retirementPlanner';
import { annuityComparisonCalculator } from './retirement/annuityComparison';
import { costOfDelayCalculator } from './retirement/costOfDelay';
import { livingAnnuityCalculator } from './retirement/livingAnnuity';
import { preservationCalculator } from './retirement/preservation';
import { raTaxBenefitCalculator } from './retirement/raTaxBenefit';
import { retirementLumpSumCalculator } from './retirement/retirementLumpSum';
import { twoPotCalculator } from './retirement/twoPot';
import { educationFundingCalculator } from './investment/educationFunding';
import { feeImpactCalculator } from './investment/feeImpact';
import { offshoreAllowanceCalculator } from './investment/offshoreAllowance';
import { savingsGoalCalculator } from './investment/savingsGoal';
import { savingsGrowthCalculator } from './investment/savingsGrowth';
import { taxFreeSavingsCalculator } from './investment/taxFreeSavings';
import { wrapperComparisonCalculator } from './investment/wrapperComparison';
import { severeIllnessCalculator } from './risk/severeIllness';

/** What a card and the "about" dialog show before a calculator is opened. */
export type CalculatorCard = Pick<
  CalculatorDefinition,
  'id' | 'title' | 'area' | 'summary' | 'answers' | 'needs' | 'gives'
>;

export const CALCULATORS: ReadonlyArray<CalculatorDefinition<CalculatorValues>> = [
  retirementPlannerCalculator,
  livingAnnuityCalculator,
  annuityComparisonCalculator,
  retirementLumpSumCalculator,
  twoPotCalculator,
  preservationCalculator,
  raTaxBenefitCalculator,
  costOfDelayCalculator,
  lifeCoverCalculator,
  disabilityCoverCalculator,
  severeIllnessCalculator,
  funeralCoverCalculator,
  businessAssuranceCalculator,
  savingsGrowthCalculator,
  savingsGoalCalculator,
  feeImpactCalculator,
  taxFreeSavingsCalculator,
  wrapperComparisonCalculator,
  offshoreAllowanceCalculator,
  educationFundingCalculator,
  incomeTaxCalculator,
  capitalGainsTaxCalculator,
  investmentIncomeTaxCalculator,
  provisionalTaxCalculator,
  medicalCreditsCalculator,
  donationsTaxCalculator,
  travelAllowanceCalculator,
  estateDutyCalculator,
  estateLiquidityCalculator,
  trustComparisonCalculator,
  budgetCalculator,
  bondRepaymentCalculator,
  bondAffordabilityCalculator,
  bondOrInvestCalculator,
  rentOrBuyCalculator,
  debtPayoffCalculator,
  vehicleFinanceCalculator,
  emergencyFundCalculator,
  inflationCalculator,
] as unknown as ReadonlyArray<CalculatorDefinition<CalculatorValues>>;

export function findCalculator(id: string): CalculatorDefinition<CalculatorValues> | undefined {
  return CALCULATORS.find((calculator) => calculator.id === id);
}

export const PLANNED_CALCULATORS: ReadonlyArray<PlannedCalculator> = [
  // Everyday tools
  {
    id: 'time-value',
    title: 'Present and future value',
    area: 'utilities',
    summary: 'Solves for present value, future value, payment, rate or term.',
  },
  {
    id: 'real-return',
    title: 'Real return',
    area: 'utilities',
    summary: 'Converts a return to its value after inflation, and back.',
  },
  {
    id: 'late-joiner-penalty',
    title: 'Medical aid late-joiner penalty',
    area: 'utilities',
    summary: 'Estimates the late-joiner penalty on a medical scheme contribution.',
  },
];
