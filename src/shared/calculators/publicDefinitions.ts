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
import { bondRepaymentCalculator } from './debt/bondRepayment.ts';
import { retirementPlannerCalculator } from './retirement/retirementPlanner.ts';
import { incomeTaxCalculator } from './tax/incomeTax.ts';
import type { CalculatorDefinition, CalculatorValues } from './types.ts';

const DEFINITIONS = [retirementPlannerCalculator, bondRepaymentCalculator, incomeTaxCalculator];

export const PUBLIC_CALCULATOR_DEFINITIONS: ReadonlyMap<
  string,
  CalculatorDefinition<CalculatorValues>
> = new Map(
  DEFINITIONS.map((definition) => [
    definition.id,
    definition as unknown as CalculatorDefinition<CalculatorValues>,
  ]),
);
