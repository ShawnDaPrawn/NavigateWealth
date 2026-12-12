/**
 * The calculator maths, checked against figures worked out by hand or with a
 * standard financial calculator, and the catalogue's own invariants.
 */
import { describe, expect, it } from 'vitest';
import {
  durationText,
  futureValue,
  futureValueOfMonthlyPayments,
  loanInstalment,
  monthlyEffectiveRate,
  netReturnProblem,
  percentProblem,
  presentValue,
  rands,
  realRate,
  runOffLoan,
} from '../maths';
import { CALCULATORS, PLANNED_CALCULATORS, findCalculator } from '../catalogue';
import { CALCULATOR_AREAS, visibleFields } from '../types';
import { bondRepaymentCalculator } from '../debt/bondRepayment';
import { inflationCalculator } from '../utilities/inflation';
import { savingsGoalCalculator } from '../investment/savingsGoal';
import { savingsGrowthCalculator } from '../investment/savingsGrowth';

const figure = (result: { figures: Array<{ label: string; value: number }> }, label: string) => {
  const found = result.figures.find((f) => f.label.startsWith(label));
  if (!found) throw new Error(`No figure "${label}"`);
  return found.value;
};

describe('maths', () => {
  it('compounds and discounts', () => {
    expect(futureValue(1000, 0.1, 2)).toBeCloseTo(1210, 6);
    expect(presentValue(1210, 0.1, 2)).toBeCloseTo(1000, 6);
  });

  it('twelve effective monthly rates make the annual rate', () => {
    expect(Math.pow(1 + monthlyEffectiveRate(0.1), 12)).toBeCloseTo(1.1, 10);
  });

  it('works out a real return', () => {
    expect(realRate(0.1, 0.05)).toBeCloseTo(0.047619, 6);
  });

  it('accumulates level monthly payments', () => {
    // 12 payments of 100 at 1% a month: 100 × ((1.01^12 − 1) / 0.01)
    expect(futureValueOfMonthlyPayments(100, 0.01, 12)).toBeCloseTo(1268.25, 2);
    expect(futureValueOfMonthlyPayments(100, 0, 24)).toBe(2400);
  });

  it('steps the payment up once a year', () => {
    // Year one 12 × 100, year two 12 × 110, no growth.
    expect(futureValueOfMonthlyPayments(100, 0, 24, 0.1)).toBeCloseTo(2520, 6);
  });

  it('works out a loan instalment', () => {
    // R1,000,000 at 12% over 20 years: the textbook R11,010.86.
    expect(loanInstalment(1_000_000, 0.12, 240)).toBeCloseTo(11010.86, 2);
    expect(loanInstalment(12_000, 0, 12)).toBe(1000);
  });

  it('runs a loan down to zero at its own instalment', () => {
    const instalment = loanInstalment(1_000_000, 0.12, 240);
    const run = runOffLoan(1_000_000, 0.12, instalment);
    expect(run.repays).toBe(true);
    expect(run.months).toBe(240);
    expect(run.totalInterest).toBeCloseTo(instalment * 240 - 1_000_000, 0);
  });

  it('says so when a payment never covers the interest', () => {
    expect(runOffLoan(1_000_000, 0.12, 5_000).repays).toBe(false);
  });

  it('writes amounts and durations', () => {
    expect(rands(1234567.4)).toBe('R1,234,567');
    expect(rands(-500)).toBe('-R500');
    // Rounding noise below half a rand is nothing, not "-R0".
    expect(rands(-0.000001)).toBe('R0');
    expect(rands(-0.4)).toBe('R0');
    expect(durationText(15)).toBe('1 year 3 months');
    expect(durationText(24)).toBe('2 years');
    expect(durationText(8)).toBe('8 months');
  });
});

describe('investment growth', () => {
  it('grows a lump sum at the return net of fees', () => {
    const result = savingsGrowthCalculator.compute({
      lumpSum: 100_000,
      monthlyContribution: 0,
      contributionEscalation: 0,
      years: 10,
      annualReturn: 10,
      annualFees: 2,
      inflation: 5,
    });
    expect(figure(result, 'Value at the end')).toBeCloseTo(100_000 * Math.pow(1.08, 10), 2);
    expect(figure(result, "In today's money")).toBeCloseTo(
      (100_000 * Math.pow(1.08, 10)) / Math.pow(1.05, 10),
      2,
    );
    expect(result.tables[0].rows).toHaveLength(10);
  });

  it('adds monthly contributions and reports what was paid in', () => {
    const result = savingsGrowthCalculator.compute({
      lumpSum: 0,
      monthlyContribution: 1_000,
      contributionEscalation: 0,
      years: 2,
      annualReturn: 0,
      annualFees: 0,
      inflation: 0,
    });
    expect(figure(result, 'Value at the end')).toBeCloseTo(24_000, 6);
    expect(figure(result, 'Total paid in')).toBeCloseTo(24_000, 6);
    expect(figure(result, 'Growth')).toBeCloseTo(0, 6);
  });

  it('refuses a term of zero and an empty investment', () => {
    const base = savingsGrowthCalculator.defaults;
    expect(savingsGrowthCalculator.problem({ ...base, years: 0 })).toMatch(/term/i);
    expect(
      savingsGrowthCalculator.problem({ ...base, lumpSum: 0, monthlyContribution: 0 }),
    ).toMatch(/amount/i);
  });
});

describe('savings goal', () => {
  it('finds the saving that reaches the goal exactly', () => {
    const values = {
      goalToday: 500_000,
      years: 10,
      alreadySaved: 50_000,
      contributionEscalation: 6,
      annualReturn: 10,
      annualFees: 1.5,
      inflation: 5,
    };
    const result = savingsGoalCalculator.compute(values);
    const needed = figure(result, 'Monthly saving needed');
    const goalThen = figure(result, 'Cost of the goal then');
    expect(goalThen).toBeCloseTo(500_000 * Math.pow(1.05, 10), 2);

    // Feed the answer back through the growth calculator: it must land on the goal.
    const check = savingsGrowthCalculator.compute({
      lumpSum: values.alreadySaved,
      monthlyContribution: needed,
      contributionEscalation: values.contributionEscalation,
      years: values.years,
      annualReturn: values.annualReturn,
      annualFees: values.annualFees,
      inflation: values.inflation,
    });
    expect(figure(check, 'Value at the end')).toBeCloseTo(goalThen, 0);
  });

  it('refuses fees that leave nothing invested instead of recommending R0 a month', () => {
    // Review finding: fees of 150% made the monthly rate NaN and the answer R0.
    expect(
      savingsGoalCalculator.problem({ ...savingsGoalCalculator.defaults, annualFees: 150 }),
    ).toMatch(/leave something invested/);
    expect(netReturnProblem(10, 1.5)).toBeNull();
    expect(netReturnProblem(-20, 0)).toBeNull();
    expect(netReturnProblem(10, -1)).toMatch(/cannot be negative/);
  });

  it('needs nothing more when existing savings already cover the goal', () => {
    const result = savingsGoalCalculator.compute({
      ...savingsGoalCalculator.defaults,
      alreadySaved: 5_000_000,
    });
    expect(figure(result, 'Monthly saving needed')).toBe(0);
    expect(result.headline).toMatch(/no further saving/i);
  });
});

describe('inflation', () => {
  it('inflates the cost and deflates the buying power', () => {
    const result = inflationCalculator.compute({ amount: 100_000, years: 20, inflation: 5 });
    expect(figure(result, 'Future cost')).toBeCloseTo(265_329.77, 2);
    expect(figure(result, 'Buying power of')).toBeCloseTo(37_688.95, 2);
    expect(figure(result, 'Buying power lost')).toBeCloseTo(62.31, 2);
    // Every five years, ending on the last year.
    expect(result.tables[0].rows.map((row) => row[0])).toEqual([5, 10, 15, 20]);
  });

  it('keeps its labels whatever the term, and writes one year as one year', () => {
    const one = inflationCalculator.compute({ amount: 100_000, years: 1, inflation: 5 });
    const twenty = inflationCalculator.compute({ amount: 100_000, years: 20, inflation: 5 });
    expect(one.figures.map((f) => f.label)).toEqual(twenty.figures.map((f) => f.label));
    expect(one.headline).toContain('in 1 year.');
    expect(one.figures[0].meta).toBe('In 1 year');
  });

  it('does not report falling prices as buying power lost', () => {
    const result = inflationCalculator.compute({ amount: 100_000, years: 20, inflation: -5 });
    expect(figure(result, 'Buying power lost')).toBe(0);
    expect(result.figures[2].meta).toBe('Prices fall, so the same rands buy 179% more');
  });
});

describe('bond repayment', () => {
  it('works out the instalment and the interest', () => {
    const result = bondRepaymentCalculator.compute({
      loanAmount: 1_000_000,
      interestRate: 12,
      termYears: 20,
      extraMonthly: 0,
    });
    expect(figure(result, 'Monthly instalment')).toBeCloseTo(11010.86, 2);
    expect(figure(result, 'Total interest')).toBeCloseTo(11010.86 * 240 - 1_000_000, -1);
    expect(result.figures).toHaveLength(3);
  });

  it('shows what an extra payment saves', () => {
    const result = bondRepaymentCalculator.compute({
      loanAmount: 1_000_000,
      interestRate: 12,
      termYears: 20,
      extraMonthly: 1_000,
    });
    const paidOffIn = figure(result, 'Paid off in');
    expect(paidOffIn).toBeLessThan(240);
    expect(paidOffIn).toBeGreaterThan(150);
    expect(figure(result, 'Interest saved')).toBeGreaterThan(0);
    expect(result.headline).toMatch(/sooner/);
  });
});

describe('percentProblem', () => {
  it('accepts a percentage inside the range and names the range when outside it', () => {
    expect(percentProblem(5, 'an inflation rate', -20, 50)).toBeNull();
    expect(percentProblem(-20, 'an inflation rate', -20, 50)).toBeNull();
    expect(percentProblem(-100, 'an inflation rate', -20, 50)).toBe(
      'Enter an inflation rate between -20% and 50%.',
    );
    expect(percentProblem(Number.NaN, 'an inflation rate', -20, 50)).not.toBeNull();
  });
});

describe('catalogue', () => {
  const areaIds = CALCULATOR_AREAS.map((area) => area.id);

  it('hands off only to a calculator that exists, with inputs it accepts', () => {
    for (const calculator of CALCULATORS) {
      const labels = (calculator.handOffs ?? []).map((handOff) => handOff.label);
      expect(new Set(labels).size, calculator.id).toBe(labels.length);
      for (const handOff of calculator.handOffs ?? []) {
        const where = `${calculator.id} to ${handOff.to}`;
        const target = findCalculator(handOff.to);
        expect(target, where).toBeDefined();
        expect(handOff.to, where).not.toBe(calculator.id);
        // A button says what happens next: no full stop, no ellipsis.
        expect(handOff.label, where).toMatch(/^[A-Z][^.…]+$/);
        if (!target) continue;
        const carried = handOff.carry(calculator.defaults, calculator.compute(calculator.defaults));
        expect(carried, where).not.toBeNull();
        if (!carried) continue;
        expect(Object.keys(carried).length, where).toBeGreaterThan(0);
        for (const [key, value] of Object.entries(carried)) {
          expect(typeof value, `${where}: ${key}`).toBe(typeof target.defaults[key]);
          const field = target.fields.find((candidate) => candidate.key === key);
          expect(field, `${where}: ${key}`).toBeDefined();
          if (field?.options) {
            expect(
              field.options.map((option) => option.value),
              `${where}: ${key}`,
            ).toContain(value);
          }
        }
        expect(target.problem({ ...target.defaults, ...carried }), where).toBeNull();
      }
    }
  });

  // Saved scenarios are compared row by row, and a row is found by its label
  // (framework/compare.ts). A label that carries an input ("Capital at 65"),
  // or that swaps with the answer ("Shortfall" / "Surplus"), splits one row
  // into two with a dash in each. What varies belongs in `meta` and `tone`.
  it('keeps every figure label fixed while the inputs change', () => {
    const moved: string[] = [];
    for (const calculator of CALCULATORS) {
      const base = calculator.compute(calculator.defaults).figures.map((f) => f.label);
      const tries: Record<string, unknown>[] = [];
      for (const field of calculator.fields) {
        const value = calculator.defaults[field.key];
        if (typeof value === 'number') {
          const steps =
            field.kind === 'currency'
              ? [0, value * 0.25, value * 4 + 1_000_000]
              : [value + 1, value + 5, Math.max(0, value - 5), value / 2];
          for (const step of steps) tries.push({ ...calculator.defaults, [field.key]: step });
        } else if (typeof value === 'boolean') {
          tries.push({ ...calculator.defaults, [field.key]: !value });
        } else if (field.options) {
          for (const option of field.options) {
            tries.push({ ...calculator.defaults, [field.key]: option.value });
          }
        }
      }
      for (const values of tries) {
        if (calculator.problem(values as never)) continue;
        const labels = calculator.compute(values as never).figures.map((f) => f.label);
        // A figure that comes and goes changes the count, which is fine: the
        // comparison shows a dash. The same count with another label is the fault.
        if (labels.length !== base.length) continue;
        labels.forEach((label, index) => {
          if (label !== base[index]) moved.push(`${calculator.id}: "${base[index]}" / "${label}"`);
        });
      }
    }
    expect([...new Set(moved)]).toEqual([]);
  });

  it('writes one year as "1 year" and one month as "1 month"', () => {
    const wrong: string[] = [];
    for (const calculator of CALCULATORS) {
      for (const field of calculator.fields) {
        if (field.kind !== 'number') continue;
        const values = { ...calculator.defaults, [field.key]: 1 };
        // An age of 1 is not a term; ages are checked by their own tests.
        if (calculator.problem(values as never)) continue;
        const result = calculator.compute(values as never);
        const text = [
          result.headline,
          ...result.notes,
          ...result.figures.flatMap((f) => [f.label, f.meta ?? '']),
          ...result.tables.flatMap((t) => [
            t.title ?? '',
            ...t.columns.map((c) => c.label),
            ...t.rows.map((r) => String(r[0])),
          ]),
        ];
        for (const line of text) {
          if (/(^|[^\d.,])1 (years|months)\b/.test(line)) {
            wrong.push(`${calculator.id} (${field.key} = 1): ${line.slice(0, 90)}`);
          }
        }
      }
    }
    expect([...new Set(wrong)]).toEqual([]);
  });

  it('gives every calculator, built or planned, an id of its own', () => {
    const ids = [...CALCULATORS.map((c) => c.id), ...PLANNED_CALCULATORS.map((c) => c.id)];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('files every calculator under a known planning area', () => {
    for (const c of [...CALCULATORS, ...PLANNED_CALCULATORS]) {
      expect(areaIds).toContain(c.area);
    }
  });

  it.each(CALCULATORS.map((c) => [c.id, c] as const))(
    '%s says what it does and calculates from its defaults',
    (_id, calculator) => {
      expect(calculator.summary.length).toBeGreaterThan(20);
      expect(calculator.answers.endsWith('?')).toBe(true);
      expect(calculator.needs.length).toBeGreaterThan(0);
      expect(calculator.gives.length).toBeGreaterThan(0);
      // Every field has a default, and every default has a field.
      expect(calculator.fields.map((f) => f.key).sort()).toEqual(
        Object.keys(calculator.defaults).sort(),
      );

      expect(calculator.problem(calculator.defaults)).toBeNull();
      const result = calculator.compute(calculator.defaults);
      expect(result.headline.length).toBeGreaterThan(20);
      expect(result.notes.length).toBeGreaterThan(0);
      for (const f of result.figures) expect(Number.isFinite(f.value)).toBe(true);
      for (const table of result.tables) {
        for (const row of table.rows) expect(row).toHaveLength(table.columns.length);
      }
    },
  );

  // Review finding: inflation of -100% divided by zero inside the retirement
  // planner and printed R0 for every today's-money figure, and a yearly
  // increase of -150% flipped the sign of a contribution every year.
  it.each(CALCULATORS.map((c) => [c.id, c] as const))(
    '%s refuses a percentage no calculation can use instead of printing nonsense',
    (_id, calculator) => {
      for (const field of calculator.fields.filter((f) => f.kind === 'percent')) {
        for (const value of [-100, -150, 1000]) {
          const values = { ...calculator.defaults, [field.key]: value };
          // A field the inputs hide is not used, so it cannot be wrong.
          if (!visibleFields(calculator.fields, values).includes(field)) continue;
          expect(calculator.problem(values), `${field.label} = ${value}`).not.toBeNull();
        }
      }
    },
  );

  it('keeps every field a control the screen can draw', () => {
    for (const calculator of CALCULATORS) {
      for (const field of calculator.fields) {
        if (field.kind === 'select') expect(field.options?.length, field.label).toBeGreaterThan(1);
        const fallback = calculator.defaults[field.key];
        expect(typeof fallback, field.label).toBe(
          field.kind === 'select' ? 'string' : field.kind === 'toggle' ? 'boolean' : 'number',
        );
      }
    }
  });

  it('finds a calculator by id', () => {
    expect(findCalculator('inflation')?.title).toBe('Inflation');
    expect(findCalculator('nope')).toBeUndefined();
  });
});
