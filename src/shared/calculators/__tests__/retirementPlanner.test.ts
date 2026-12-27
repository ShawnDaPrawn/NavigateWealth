/**
 * The retirement planner must agree with the Retirement FNA (it runs the same
 * engine), and its year-by-year path must land on the engine's own figures.
 */
import { describe, expect, it } from 'vitest';
import { calculateRetirement } from '../../fna-calculations/retirement';
import { retirementPlannerCalculator as planner } from '../retirement/retirementPlanner';
import { restoreCalculatorValues } from '../types';

const base = planner.defaults;
const figure = (values: typeof base, label: string) => {
  const found = planner.compute(values).figures.find((f) => f.label.startsWith(label));
  if (!found) throw new Error(`No figure "${label}"`);
  return found;
};
const rows = (values: typeof base) => planner.compute(values).tables[0].rows as number[][];

describe('retirement planner', () => {
  it('gives the same capital as the Retirement FNA engine for the same inputs', () => {
    const fna = calculateRetirement(
      {
        currentAge: 40,
        retirementAge: 65,
        currentGrossMonthlyIncome: 50_000,
        currentMonthlyContribution: 7_500,
        currentRetirementSavings: 500_000,
      },
      {
        yearsInRetirement: 25,
        replacementRatio: 0.75,
        inflationRate: 0.06,
        preRetirementReturn: 0.1,
        postRetirementReturn: 0.08,
        salaryEscalation: 0.07,
      },
    );
    expect(figure(base, 'Capital at retirement').value).toBeCloseTo(fna.projectedCapital, 6);
    expect(figure(base, 'Capital needed').value).toBeCloseTo(fna.requiredCapital, 6);
    expect(figure(base, 'Shortfall').value).toBeCloseTo(fna.capitalShortfall, 6);
    expect(figure(base, 'Extra monthly contribution').value).toBeCloseTo(
      fna.requiredAdditionalContribution,
      6,
    );
  });

  it('walks year by year to exactly the projected capital at retirement', () => {
    const table = rows(base);
    const atRetirement = table[65 - 40 - 1];
    expect(atRetirement[0]).toBe(65);
    expect(atRetirement[4]).toBeCloseTo(figure(base, 'Capital at retirement').value, 2);
    // First year: twelve contributions, escalating monthly from R7,500.
    expect(table[0][1]).toBeGreaterThan(7_500 * 12);
    expect(table[0][1]).toBeLessThan(7_500 * 12 * 1.07);
  });

  it('closes the gap exactly when the extra contribution is paid', () => {
    const extra = figure(base, 'Extra monthly contribution').value;
    expect(extra).toBeGreaterThan(0);
    const funded = { ...base, monthlyContribution: base.monthlyContribution + extra };
    const result = planner.compute(funded);
    expect(result.headline).toMatch(/^On track/);
    expect(figure(funded, 'Shortfall').value).toBe(0);
    // Fully funded capital pays the target income for the whole period and
    // ends at nothing: the drawdown path and the engine's annuity agree.
    const last = rows(funded).at(-1)!;
    expect(last[0]).toBe(65 + 25);
    expect(Math.abs(last[4])).toBeLessThan(figure(funded, 'Capital at retirement').value * 1e-6);
    expect(figure(funded, 'Capital lasts to age').value).toBe(90);
    expect(figure(funded, 'Income the capital sustains').value).toBeCloseTo(
      figure(funded, 'Target monthly income').value,
      0,
    );
  });

  it('says when the money runs out if there is a shortfall', () => {
    const lasts = figure(base, 'Capital lasts to age');
    expect(lasts.value).toBeGreaterThan(65);
    expect(lasts.value).toBeLessThan(90);
    expect(lasts.tone).toBe('bad');
    expect(rows(base).at(-1)![4]).toBe(0);
    expect(planner.compute(base).headline).toMatch(/short of/);
  });

  it('counts other retirement income against the income the capital must fund', () => {
    const withRental = { ...base, otherMonthlyRetirementIncome: 10_000 };
    expect(figure(withRental, 'Capital needed').value).toBeLessThan(
      figure(base, 'Capital needed').value,
    );
    expect(figure(withRental, 'Income the capital sustains').value).toEqual(
      figure(base, 'Income the capital sustains').value,
    );
    const rentalOnly = { ...withRental, currentRetirementSavings: 0, monthlyContribution: 0 };
    expect(figure(rentalOnly, 'Income the capital sustains').value).toBe(0);
    expect(figure(rentalOnly, 'Other monthly income').value).toBe(10_000);
    expect(rows(rentalOnly).at(-1)![2]).toBe(0);
  });

  it('rates the first withdrawal using the same year-end timing as the table', () => {
    const example = {
      ...base,
      currentAge: 64,
      retirementAge: 65,
      grossMonthlyIncome: 40000,
      currentRetirementSavings: 8000000,
      monthlyContribution: 0,
      replacementRatio: 80,
      preRetirementReturn: 0,
      postRetirementReturn: 8,
      annualFees: 0,
      salaryEscalation: 0,
      inflation: 6,
    };
    const [opening, first] = rows(example);
    expect(first[2]).toBeCloseTo(407040, 2);
    const drawdown = figure(example, 'First-year drawdown');
    expect(drawdown.value).toBeCloseTo((first[2] / opening[4]) * 100, 5);
    expect(drawdown.tone).toBe('warn');
    const justAbove = { ...example, grossMonthlyIncome: 39500 };
    expect(figure(justAbove, 'First-year drawdown').meta).toMatch(/above 5% before rounding/);
    expect(planner.compute(justAbove).notes.join(' ')).toContain('just over 5.0%');
    expect(figure({ ...example, inflation: 0 }, 'First-year drawdown')).toMatchObject({
      value: 4.8,
      tone: 'ok',
    });
  });

  it('distinguishes an impossible drawdown from a plan that needs no withdrawal', () => {
    const empty = { ...base, currentRetirementSavings: 0, monthlyContribution: 0 };
    expect(planner.compute(empty).figures.some((f) => f.label === 'First-year drawdown')).toBe(
      false,
    );
    const unfunded = figure(empty, 'Unfunded monthly income');
    expect(unfunded.value).toBeCloseTo(figure(empty, 'Target monthly income').value, 2);
    expect(unfunded.meta).toContain('First-year drawdown unavailable');
    expect(unfunded.tone).toBe('bad');
    const covered = { ...empty, otherMonthlyRetirementIncome: 100_000 };
    expect(figure(covered, 'First-year drawdown')).toMatchObject({
      value: 0,
      format: 'percent',
      tone: 'ok',
    });
  });

  it('takes fees off the returns', () => {
    const withFees = { ...base, annualFees: 1.5 };
    expect(figure(withFees, 'Capital at retirement').value).toBeLessThan(
      figure(base, 'Capital at retirement').value,
    );
    expect(planner.compute(withFees).notes.join(' ')).toMatch(/Fees of 1.5% a year/);
  });

  it('refuses inputs it cannot calculate', () => {
    expect(planner.problem(base)).toBeNull();
    expect(planner.problem({ ...base, retirementAge: 40 })).toMatch(/later than the current age/);
    expect(planner.problem({ ...base, grossMonthlyIncome: 0 })).toMatch(/gross monthly income/);
    expect(planner.problem({ ...base, yearsInRetirement: 0 })).toMatch(/years in retirement/);
  });

  it("reopens a scenario saved by the planner's first version", () => {
    const restored = restoreCalculatorValues(planner, {
      currentAge: 35,
      retirementAge: 60,
      lifeExpectancyAge: 90,
      currentSavings: 250_000,
      contributionAmount: 60_000,
      contributionFrequency: 'annually',
      contributionGrowthRate: 6,
      nominalReturn: 11,
      inflation: 5,
      annualFee: 1.5,
      isNominal: false,
    });
    expect(restored).toMatchObject({
      currentAge: 35,
      retirementAge: 60,
      yearsInRetirement: 30,
      currentRetirementSavings: 250_000,
      monthlyContribution: 5_000,
      salaryEscalation: 6,
      preRetirementReturn: 11,
      inflation: 5,
      annualFees: 1.5,
      grossMonthlyIncome: base.grossMonthlyIncome,
    });
    expect(planner.problem(restored)).toBeNull();
  });

  it("fills only what the client's profile has, preferring the date of birth for age", () => {
    expect(
      planner.prefill!.map({
        currentAge: 30,
        ageFromDateOfBirth: 47,
        intendedRetirementAge: 63,
        grossMonthlyIncome: 82_000,
        netMonthlyIncome: 55_000,
        totalMonthlyContribution: 0,
        totalCurrentRetirementCapital: 1_250_000,
      }),
    ).toEqual({
      currentAge: 47,
      retirementAge: 63,
      grossMonthlyIncome: 82_000,
      currentRetirementSavings: 1_250_000,
    });
  });
});
