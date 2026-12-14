/**
 * The public calculators each service page links to, by the page's `seoKey`.
 *
 * Read from public-calculators.json, not through the calculator catalogue,
 * so a service page loads the cards' words and never the calculators
 * themselves. An id here must be a public calculator;
 * serviceCalculators.test.ts checks it. A page with none (Medical Aid) shows
 * no calculators.
 */
import data from '../../shared/calculators/public-calculators.json';
import type { CalculatorCardData } from './CalculatorCardList';

export const SERVICE_CALCULATORS: Readonly<Record<string, readonly string[]>> = {
  'risk-management': ['life-cover', 'emergency-fund'],
  'retirement-planning': ['retirement', 'two-pot', 'cost-of-delay'],
  'investment-management': ['tfsa', 'savings-goal', 'education-funding'],
  'tax-planning': ['income-tax', 'tfsa', 'two-pot'],
  'estate-planning': ['estate-duty', 'life-cover'],
  'financial-planning': ['retirement', 'bond-affordability', 'emergency-fund'],
  'employee-benefits': ['retirement', 'income-tax'],
};

/** The cards of the calculators a service page links to, in the order above. */
export function serviceCalculators(seoKey: string): CalculatorCardData[] {
  return (SERVICE_CALCULATORS[seoKey] ?? []).flatMap((id) => {
    const entry = data.calculators.find((calculator) => calculator.id === id);
    return entry ? [{ id, path: `${data.index.path}/${id}`, card: entry.card }] : [];
  });
}
