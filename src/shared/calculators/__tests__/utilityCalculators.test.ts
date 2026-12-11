/**
 * The everyday tools, checked against figures worked out by hand.
 * 12.682503% a year is 1% a month.
 */
import { describe, expect, it } from 'vitest';
import {
  lateJoinerPenaltyCalculator as lateJoiner,
  lateJoinerRate,
  penaltyBandYears,
} from '../utilities/lateJoinerPenalty';
import {
  nominalReturnFor,
  realReturnCalculator as realReturn,
  realReturnFrom,
} from '../utilities/realReturn';
import { solveTimeValue, timeValueCalculator as timeValue } from '../utilities/timeValue';
import type { CalculatorResult } from '../types';

const ONE_PERCENT_A_MONTH = Math.pow(1.01, 12) - 1;

const figure = (result: CalculatorResult, label: string) => {
  const found = result.figures.find((f) => f.label.startsWith(label));
  if (!found) throw new Error(`No figure "${label}"`);
  return found.value;
};

describe('present and future value', () => {
  const lump = { present: 100_000, future: 121_000, payment: 0, annualRate: 0.1, years: 2 };
  const monthly = {
    present: 0,
    future: 12_682.503,
    payment: 1000,
    annualRate: ONE_PERCENT_A_MONTH,
    years: 1,
  };

  it('solves each of the five from the other four', () => {
    // 100,000 × 1.1² = 121,000.
    expect(solveTimeValue('futureValue', lump).solved).toBeCloseTo(121_000, 6);
    expect(solveTimeValue('presentValue', lump).solved).toBeCloseTo(100_000, 6);
    expect(solveTimeValue('annualRate', lump).solved).toBeCloseTo(0.1, 8);
    expect(solveTimeValue('years', lump).solved).toBeCloseTo(2, 6);
    // 1,000 × (1.01^12 − 1) ÷ 0.01 = 12,682.50.
    expect(solveTimeValue('futureValue', monthly).solved).toBeCloseTo(12_682.503, 2);
    expect(solveTimeValue('payment', monthly).solved).toBeCloseTo(1000, 4);
    expect(solveTimeValue('years', monthly).solved).toBeCloseTo(1, 4);
    expect(solveTimeValue('annualRate', monthly).solved).toBeCloseTo(ONE_PERCENT_A_MONTH, 8);
  });

  it('says why there is no answer', () => {
    expect(solveTimeValue('years', { ...lump, annualRate: 0 }).problem).toContain('not reached');
    expect(solveTimeValue('years', { ...lump, present: 121_000 }).problem).toContain('already');
    expect(solveTimeValue('payment', { ...lump, future: 110_000 }).problem).toContain(
      'with no payment',
    );
    expect(solveTimeValue('presentValue', { ...monthly, future: 10_000 }).problem).toContain(
      'payments alone',
    );
    expect(solveTimeValue('annualRate', { ...lump, future: 1 }).problem).toContain(
      'No yearly rate',
    );
  });

  it('shows only the four fields that are inputs, and reports the fifth', () => {
    const values = { ...timeValue.defaults, solveFor: 'payment' };
    const keys = timeValue.fields
      .filter((field) => field.visible?.(values) ?? true)
      .map((field) => field.key);
    expect(keys).toEqual(['solveFor', 'presentValue', 'futureValue', 'annualRate', 'years']);
    const result = timeValue.compute(values);
    expect(result.figures[0].label).toBe('Monthly payment');
    // The payment found does reach the amount at the end.
    expect(
      solveTimeValue('futureValue', {
        present: 100_000,
        future: 0,
        payment: result.figures[0].value,
        annualRate: 0.09,
        years: 15,
      }).solved,
    ).toBeCloseTo(1_000_000, 2);
    expect(figure(result, 'Paid in over the term')).toBeCloseTo(
      100_000 + result.figures[0].value * 180,
      6,
    );
    expect(result.tables[0].rows).toHaveLength(15);
  });

  it('reports a rate and a term in their own units', () => {
    const asRate = timeValue.compute({ ...timeValue.defaults, solveFor: 'annualRate' });
    expect(asRate.figures[0]).toMatchObject({ label: 'Yearly rate', format: 'percent' });
    const asTerm = timeValue.compute({
      solveFor: 'years',
      presentValue: 100_000,
      futureValue: 121_000,
      payment: 0,
      annualRate: 10,
      years: 0,
    });
    expect(asTerm.figures[0]).toMatchObject({ label: 'Term', value: 24, format: 'months' });
    expect(asTerm.headline).toContain('in 2 years');
  });

  it('counts a solved term to the month the amount is reached, not the nearest month', () => {
    // R2,000 a month at 9% is R24,975 after 12 months: R26,000 comes in month 13.
    const result = timeValue.compute({
      solveFor: 'years',
      presentValue: 0,
      futureValue: 26_000,
      payment: 2_000,
      annualRate: 9,
      years: 0,
    });
    expect(result.figures[0]).toMatchObject({ label: 'Term', value: 13 });
    expect(result.headline).toContain('1 year 1 month');
    const paidIn = result.figures.find((f) => f.label === 'Paid in over the term')?.value ?? 0;
    const growth = result.figures.find((f) => f.label === 'Growth')?.value ?? 0;
    const atEnd = result.figures.find((f) => f.label === 'Amount at the end')?.value ?? 0;
    expect(paidIn).toBe(26_000);
    expect(atEnd).toBeGreaterThanOrEqual(26_000);
    expect(growth).toBeCloseTo(atEnd - paidIn, 6);
  });

  it('checks only the fields in use', () => {
    expect(timeValue.problem({ ...timeValue.defaults, solveFor: 'years', years: -5 })).toBeNull();
    expect(timeValue.problem({ ...timeValue.defaults, years: -5 })).toContain('term');
    expect(timeValue.problem({ ...timeValue.defaults, solveFor: 'nothing' })).toContain('Choose');
    expect(
      timeValue.problem({ ...timeValue.defaults, solveFor: 'years', annualRate: 0, payment: 0 }),
    ).toContain('not reached');
  });
});

describe('real return', () => {
  it('divides by inflation instead of subtracting it', () => {
    // 1.10 ÷ 1.05 − 1.
    expect(realReturnFrom(0.1, 0.05, 0, 0).real).toBeCloseTo(0.047619, 6);
  });

  it('takes fees off first, then tax, then inflation', () => {
    // (10% − 1%) × 80% = 7.2%; 1.072 ÷ 1.05 − 1 = 2.0952%.
    const { net, real } = realReturnFrom(0.1, 0.05, 0.01, 0.2);
    expect(net).toBeCloseTo(0.072, 10);
    expect(real).toBeCloseTo(0.020952, 6);
  });

  it('works back to the return needed', () => {
    expect(nominalReturnFor(0.047619048, 0.05, 0, 0)).toBeCloseTo(0.1, 8);
    const needed = nominalReturnFor(0.04, 0.05, 0.01, 0.2);
    expect(realReturnFrom(needed, 0.05, 0.01, 0.2).real).toBeCloseTo(0.04, 10);
  });

  it('gives a loss no tax relief, either way round', () => {
    // −10% less 1% of fees is −11%, and no tax is paid on a loss.
    const { net, real } = realReturnFrom(-0.1, 0.05, 0.01, 0.3);
    expect(net).toBeCloseTo(-0.11, 10);
    expect(real).toBeCloseTo(0.89 / 1.05 - 1, 10);
    // −5% after 2% inflation needs −3.1% after fees and tax, so −2.1% before fees.
    expect(nominalReturnFor(-0.05, 0.02, 0.01, 0.3)).toBeCloseTo(-0.021, 10);
    expect(realReturnFrom(-0.021, 0.02, 0.01, 0.3).real).toBeCloseTo(-0.05, 10);
  });

  it('reports both directions and what an amount becomes', () => {
    const forward = realReturn.compute({ ...realReturn.defaults, fees: 0 });
    expect(figure(forward, 'After inflation as well')).toBeCloseTo(4.7619, 3);
    // 100,000 × 1.1^5.
    expect(forward.tables[0].rows[0][1]).toBeCloseTo(161_051, 2);
    // In today's money: 100,000 × (1.1 ÷ 1.05)^5.
    expect(forward.tables[0].rows[0][3]).toBeCloseTo(100_000 * Math.pow(1.1 / 1.05, 5), 4);
    const back = realReturn.compute({ ...realReturn.defaults, mode: 'nominal', returnPercent: 4 });
    // (1.04 × 1.05 − 1) + 1% of fees = 10.2%.
    expect(figure(back, 'Return before fees and tax')).toBeCloseTo(10.2, 6);
    expect(back.headline).toContain('must return 10.2% a year');
  });
});

describe('medical aid late-joiner penalty', () => {
  it('counts the years in the penalty band from 35, less earlier cover', () => {
    expect(penaltyBandYears(34, 0)).toBe(0);
    expect(penaltyBandYears(35, 0)).toBe(0);
    expect(penaltyBandYears(36, 0)).toBe(1);
    // 52 − (35 + 6).
    expect(penaltyBandYears(52, 6)).toBe(11);
    // More cover than years since 35 is not a credit.
    expect(penaltyBandYears(40, 20)).toBe(0);
  });

  it('applies each band at its edges', () => {
    expect(lateJoinerRate(0)).toBe(0);
    expect(lateJoinerRate(1)).toBe(0.05);
    expect(lateJoinerRate(4)).toBe(0.05);
    expect(lateJoinerRate(5)).toBe(0.25);
    expect(lateJoinerRate(14)).toBe(0.25);
    expect(lateJoinerRate(15)).toBe(0.5);
    expect(lateJoinerRate(24)).toBe(0.5);
    expect(lateJoinerRate(25)).toBe(0.75);
    expect(lateJoinerRate(60)).toBe(0.75);
  });

  it('prices the penalty on the contribution', () => {
    const result = lateJoiner.compute(lateJoiner.defaults);
    // 11 years in the band is 25% of 4,200.
    expect(figure(result, 'Largest penalty')).toBe(25);
    expect(figure(result, 'Penalty a month')).toBe(1_050);
    expect(figure(result, 'Contribution with the penalty')).toBe(5_250);
    expect(figure(result, 'Penalty a year')).toBe(12_600);
    expect(figure(result, 'Years in the penalty band')).toBe(11);
    // Seven more years of proved cover leaves 4 in the band: 5%.
    expect(figure(result, 'More years of cover to prove')).toBe(7);
    expect(result.figures.find((f) => f.label.startsWith('More years'))?.meta).toContain('5%');
    expect(result.tables[0].rows[1][0]).toBe('5 to 14 years (this case)');
    expect(result.tables[0].rows[3]).toEqual(['25 years or more', '75%', 3_150]);
  });

  it('shows the worked sum only when there are years in the band', () => {
    const sum = (result: CalculatorResult) => result.notes.find((note) => note.includes('here '));
    expect(sum(lateJoiner.compute(lateJoiner.defaults))).toContain('= 11.');
    for (const values of [
      { ...lateJoiner.defaults, age: 60, coveredSince2001: true },
      { ...lateJoiner.defaults, age: 52, yearsCovered: 30 },
      { ...lateJoiner.defaults, age: 30, yearsCovered: 0 },
    ]) {
      expect(sum(lateJoiner.compute(values))).toBeUndefined();
    }
  });

  it('charges nothing under 35, with enough cover, or with cover since before April 2001', () => {
    expect(lateJoiner.compute({ ...lateJoiner.defaults, age: 30 }).headline).toContain('Under 35');
    expect(lateJoiner.compute({ ...lateJoiner.defaults, yearsCovered: 17 }).headline).toContain(
      'no years in the penalty band',
    );
    const exempt = lateJoiner.compute({ ...lateJoiner.defaults, coveredSince2001: true });
    expect(figure(exempt, 'Penalty a month')).toBe(0);
    expect(exempt.headline).toContain('since before 1 April 2001');
    // The years of cover are not asked for, or checked, once that is ticked.
    expect(
      lateJoiner.problem({ ...lateJoiner.defaults, coveredSince2001: true, yearsCovered: -1 }),
    ).toBeNull();
    expect(lateJoiner.problem({ ...lateJoiner.defaults, yearsCovered: 60 })).toContain(
      'cannot be more than the age',
    );
  });
});
