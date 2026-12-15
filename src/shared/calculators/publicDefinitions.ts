/**
 * The definitions of the public calculators, by id, for code that cannot
 * read `public-calculators.json` through `publicCatalogue.ts`: the
 * `calculators` Edge Function, which works a visitor's report out again from
 * their inputs before it emails it.
 *
 * It imports only these definitions, not the whole catalogue, so the function
 * stays small. The ids must be the ids in `public-calculators.json`;
 * `publicCatalogue.test.ts` checks it, so a calculator added to the website
 * is added here too.
 */
import { bondAffordabilityCalculator } from './debt/bondAffordability.ts';
import { bondRepaymentCalculator } from './debt/bondRepayment.ts';
import { emergencyFundCalculator } from './debt/emergencyFund.ts';
import { estateDutyCalculator } from './estate/estateDuty.ts';
import { educationFundingCalculator } from './investment/educationFunding.ts';
import { savingsGoalCalculator } from './investment/savingsGoal.ts';
import { taxFreeSavingsCalculator } from './investment/taxFreeSavings.ts';
import { costOfDelayCalculator } from './retirement/costOfDelay.ts';
import { retirementPlannerCalculator } from './retirement/retirementPlanner.ts';
import { twoPotCalculator } from './retirement/twoPot.ts';
import { lifeCoverCalculator } from './risk/lifeCover.ts';
import { incomeTaxCalculator } from './tax/incomeTax.ts';
import type { CalculatorDefinition, CalculatorValues } from './types.ts';

const DEFINITIONS = [
  retirementPlannerCalculator,
  twoPotCalculator,
  costOfDelayCalculator,
  bondRepaymentCalculator,
  bondAffordabilityCalculator,
  emergencyFundCalculator,
  incomeTaxCalculator,
  taxFreeSavingsCalculator,
  savingsGoalCalculator,
  educationFundingCalculator,
  lifeCoverCalculator,
  estateDutyCalculator,
];

export const PUBLIC_CALCULATOR_DEFINITIONS: ReadonlyMap<
  string,
  CalculatorDefinition<CalculatorValues>
> = new Map(
  DEFINITIONS.map((definition) => [
    definition.id,
    definition as unknown as CalculatorDefinition<CalculatorValues>,
  ]),
);
