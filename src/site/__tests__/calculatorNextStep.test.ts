/**
 * The next step a public calculator offers under its answer: there is one
 * only once there is an answer, it follows the answer, and its links are
 * plain paths to pages the app serves, with no figure in them.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { calculatorNextStep } from '../sections/calculatorNextStep';
import { PUBLIC_CALCULATORS } from '../../shared/calculators/publicCatalogue';
import { findCalculator } from '../../shared/calculators/catalogue';
import { QUOTE_SERVICES as QUOTE_SERVICE_CONFIGS } from '../../components/pages/quote/constants';

const ROUTES = new Set(
  [...readFileSync('src/app/AppRoutes.tsx', 'utf8').matchAll(/path="([^"]+)"/g)].map((m) => m[1]),
);
const QUOTE_SERVICES = new Set<string>(QUOTE_SERVICE_CONFIGS.map((service) => service.id));

function served(path: string): boolean {
  if (ROUTES.has(path)) return true;
  const service = path.match(/^\/get-quote\/([a-z-]+)$/)?.[1];
  return service !== undefined && ROUTES.has('/get-quote/:service') && QUOTE_SERVICES.has(service);
}

describe('calculatorNextStep', () => {
  it('offers nothing until there is an answer', () => {
    for (const calculator of PUBLIC_CALCULATORS) {
      expect(calculatorNextStep(calculator.id, null)).toBeNull();
    }
  });

  it.each(PUBLIC_CALCULATORS.map((c) => [c.id, c] as const))(
    '%s leads to pages the app serves, with nothing in the address but the path',
    (_id, calculator) => {
      const { definition } = calculator;
      const step = calculatorNextStep(calculator.id, definition.compute(definition.defaults))!;
      for (const link of [step.primary, step.secondary].filter(Boolean)) {
        expect(link!.to).toMatch(/^\/[a-z/-]+$/);
        expect(served(link!.to), link!.to).toBe(true);
      }
    },
  );

  it('reads a retirement shortfall differently from a plan on track', () => {
    const retirement = findCalculator('retirement')!;
    const short = retirement.compute({ ...retirement.defaults, monthlyContribution: 0 });
    const ahead = retirement.compute({
      ...retirement.defaults,
      currentRetirementSavings: 100_000_000,
    });
    expect(calculatorNextStep('retirement', short)!.title).toBe('There is a gap to close');
    expect(calculatorNextStep('retirement', ahead)!.title).toBe('On track, on these figures');
  });

  it('points income tax at a tax planning quote first', () => {
    const tax = findCalculator('income-tax')!;
    const step = calculatorNextStep('income-tax', tax.compute(tax.defaults))!;
    expect(step.primary).toMatchObject({ to: '/get-quote/tax-planning', kind: 'quote' });
  });
});
