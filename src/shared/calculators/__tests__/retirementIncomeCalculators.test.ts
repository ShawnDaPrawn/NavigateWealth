/**
 * The retirement income calculators, checked against figures worked out by
 * hand from the 2026/27 lump sum and income tax tables.
 */
import { describe, expect, it } from 'vitest';
import {
  retirementLumpSumTax,
  taxFreeRetirementLumpSumLeft,
  withdrawalLumpSumTax,
} from '../../tax/lumpSumTax';
import { TAX_YEAR } from '../../tax/taxYear';
import { annuityComparisonCalculator as comparison } from '../retirement/annuityComparison';
import { costOfDelayCalculator as delay } from '../retirement/costOfDelay';
import { runDrawdown } from '../retirement/drawdown';
import { livingAnnuityCalculator as living } from '../retirement/livingAnnuity';
import { preservationCalculator as preservation } from '../retirement/preservation';
import { raTaxBenefitCalculator as ra } from '../retirement/raTaxBenefit';
import { retirementLumpSumCalculator as lumpSum } from '../retirement/retirementLumpSum';
import { twoPotCalculator as twoPot } from '../retirement/twoPot';
import type { CalculatorResult } from '../types';

const figure = (result: CalculatorResult, label: string) => {
  const found = result.figures.find((f) => f.label.startsWith(label));
  if (!found) throw new Error(`No figure "${label}"`);
  return found.value;
};
const row = (result: CalculatorResult, table: number, label: string) => {
  const found = result.tables[table].rows.find((r) => String(r[0]).startsWith(label));
  if (!found) throw new Error(`No row "${label}"`);
  return found;
};

describe('lump sum tax', () => {
  it('keeps each table consistent with the band below it', () => {
    for (const table of [
      TAX_YEAR.retirementLumpSums.retirementTable,
      TAX_YEAR.retirementLumpSums.withdrawalTable,
    ]) {
      for (let i = 1; i < table.length; i++) {
        const below = table[i - 1];
        expect(table[i].base).toBeCloseTo(
          below.base + (table[i].threshold - below.threshold) * below.rate,
          6,
        );
      }
    }
  });

  it('taxes a retirement lump sum on its own table', () => {
    expect(retirementLumpSumTax(550_000)).toBe(0);
    expect(retirementLumpSumTax(770_000)).toBeCloseTo(39_600, 6);
    // R143,550 + 36% of R845,000.
    expect(retirementLumpSumTax(2_000_000)).toBeCloseTo(447_750, 6);
  });

  it('counts earlier lump sums against the tax-free band', () => {
    // The band is used up, so the next R220,000 is all at 18%.
    expect(retirementLumpSumTax(220_000, 550_000)).toBeCloseTo(39_600, 6);
    expect(taxFreeRetirementLumpSumLeft(200_000)).toBe(350_000);
    expect(taxFreeRetirementLumpSumLeft(900_000)).toBe(0);
  });

  it('taxes a withdrawal before retirement more heavily', () => {
    expect(withdrawalLumpSumTax(27_500)).toBe(0);
    // R125,730 + 27% of R74,000.
    expect(withdrawalLumpSumTax(800_000)).toBeCloseTo(145_710, 6);
    expect(withdrawalLumpSumTax(100_000, 726_000)).toBeCloseTo(27_000, 6);
  });
});

describe('living annuity drawdown', () => {
  it('runs the first two years by hand', () => {
    const run = runDrawdown({
      capital: 5_000_000,
      drawdownRate: 0.05,
      netReturn: 0.075,
      inflation: 0.05,
      age: 65,
    });
    expect(run.years[0]).toMatchObject({ age: 65, capital: 5_000_000, income: 250_000 });
    // Income is drawn through the year, so it misses half a year's growth.
    const afterOne = 5_000_000 * 1.075 - 250_000 * Math.sqrt(1.075);
    expect(run.years[1].capital).toBeCloseTo(afterOne, 4);
    expect(run.years[1].income).toBeCloseTo(262_500, 6);
    expect(run.years[1].realIncome).toBeCloseTo(250_000, 6);
    expect(run.years[run.years.length - 1].age).toBe(100);
  });

  it('holds the income at 17.5% of the capital once it gets there', () => {
    const run = runDrawdown({
      capital: 1_000_000,
      drawdownRate: 0.175,
      netReturn: 0.075,
      inflation: 0.05,
      age: 65,
    });
    expect(run.cappedFromAge).toBe(66);
    expect(run.years[1].rate).toBeCloseTo(0.175, 9);
    expect(run.years[1].income).toBeLessThan(175_000 * 1.05);
    expect(run.halvedAtAge).not.toBeNull();
  });

  it('never pays less than 2.5% of the capital', () => {
    const run = runDrawdown({
      capital: 1_000_000,
      drawdownRate: 0.025,
      netReturn: 0.15,
      inflation: 0.05,
      age: 65,
    });
    expect(run.cappedFromAge).toBeNull();
    for (const year of run.years) expect(year.rate).toBeGreaterThanOrEqual(0.025 - 1e-12);
    expect(run.years[5].income).toBeCloseTo(run.years[5].capital * 0.025, 6);
  });

  it('reports the starting income and when it starts to fall', () => {
    const result = living.compute(living.defaults);
    expect(figure(result, 'Income a month to start')).toBeCloseTo(250_000 / 12, 6);
    const fallsAt = figure(result, 'Income starts to fall at age');
    const table = result.tables[0];
    expect(table.rows).toHaveLength(36);
    const cappedRow = table.rows.find((r) => r[0] === fallsAt);
    expect(cappedRow?.[2]).toBeCloseTo(17.5, 6);
    expect(result.headline).toContain(`until age ${fallsAt}`);
  });

  it('says so when the income lasts the whole projection', () => {
    const result = living.compute({ ...living.defaults, drawdownRate: 2.5 });
    expect(figure(result, 'Income keeps pace with inflation to age')).toBe(100);
    expect(result.headline).toContain('keeps pace with inflation to age 100');
  });

  it('keeps the drawdown inside the band', () => {
    expect(living.problem({ ...living.defaults, drawdownRate: 2 })).toMatch(/2\.5% and 17\.5%/);
    expect(living.problem({ ...living.defaults, drawdownRate: 18 })).not.toBeNull();
  });
});

describe('living or life annuity', () => {
  it('starts each option where the quote and the drawdown put it', () => {
    const result = comparison.compute(comparison.defaults);
    expect(figure(result, 'Life annuity a month')).toBeCloseTo(375_000 / 12, 6);
    expect(figure(result, 'Living annuity a month')).toBeCloseTo(250_000 / 12, 6);
    // Half the capital at 7.5%, half drawn at 5%.
    expect(figure(result, 'Blend a month')).toBeCloseTo((187_500 + 125_000) / 12, 6);
  });

  it('keeps a life annuity that rises with inflation level in today’s money', () => {
    const result = comparison.compute(comparison.defaults);
    for (const r of result.tables[0].rows) expect(r[1]).toBeCloseTo(375_000 / 12, 4);
    // The blend's income is always between the two.
    for (const r of result.tables[0].rows) {
      const [, life, own, blend] = r as number[];
      expect(blend).toBeGreaterThanOrEqual(Math.min(life, own) - 1e-6);
      expect(blend).toBeLessThanOrEqual(Math.max(life, own) + 1e-6);
    }
  });

  it('erodes a level life annuity by inflation', () => {
    const result = comparison.compute({ ...comparison.defaults, lifeAnnuityIncrease: 0 });
    const tenYearsOn = result.tables[0].rows[10];
    expect(tenYearsOn[1]).toBeCloseTo(375_000 / 12 / Math.pow(1.05, 10), 4);
  });
});

describe('retirement lump sum', () => {
  it('works a third of a R6 million fund by hand', () => {
    const result = lumpSum.compute(lumpSum.defaults);
    expect(figure(result, 'Tax on the lump sum')).toBeCloseTo(447_750, 6);
    expect(figure(result, 'Cash in hand')).toBeCloseTo(1_552_250, 6);
    // R4,000,000 at 6% a year.
    expect(figure(result, 'Pension a month from the rest')).toBeCloseTo(20_000, 6);
    expect(figure(result, 'Pension a month given up')).toBeCloseTo(10_000, 6);
    expect(figure(result, 'Lump sum still tax free')).toBe(550_000);
    const bands = result.tables[0].rows;
    expect(bands.map((r) => r[2])).toEqual([550_000, 220_000, 385_000, 845_000]);
    expect(bands.reduce((sum, r) => sum + (r[3] as number), 0)).toBeCloseTo(447_750, 6);
    expect(result.notes.join(' ')).toContain('A lump sum of R550,000 would be free of tax');
  });

  it('starts in the band earlier lump sums reached', () => {
    const result = lumpSum.compute({
      ...lumpSum.defaults,
      lumpSum: 220_000,
      earlierLumpSums: 550_000,
    });
    expect(figure(result, 'Tax on the lump sum')).toBeCloseTo(39_600, 6);
    expect(result.tables[0].rows).toHaveLength(1);
    expect(result.tables[0].rows[0][0]).toBe('R550,000 to R770,000');
  });

  it('says a tax-free lump sum is tax free', () => {
    const result = lumpSum.compute({ ...lumpSum.defaults, lumpSum: 500_000 });
    expect(figure(result, 'Tax on the lump sum')).toBe(0);
    expect(result.headline).toContain('is tax free');
  });

  it('flags more than a third, and never more than the fund', () => {
    const result = lumpSum.compute({ ...lumpSum.defaults, lumpSum: 3_000_000 });
    expect(result.notes.join(' ')).toContain('more than a third of the fund (R2,000,000)');
    expect(lumpSum.problem({ ...lumpSum.defaults, lumpSum: 7_000_000 })).toMatch(/more than/);
    // A small fund can be taken whole.
    const small = lumpSum.compute({ ...lumpSum.defaults, fundValue: 300_000, lumpSum: 300_000 });
    expect(small.notes.join(' ')).not.toContain('more than a third of the fund (');
  });
});

describe('two-pot withdrawal', () => {
  it('taxes the withdrawal at the member’s marginal rate', () => {
    // R480,000 and R510,000 are both in the 31% bracket.
    const result = twoPot.compute(twoPot.defaults);
    expect(figure(result, 'Tax on the withdrawal')).toBeCloseTo(9_300, 6);
    expect(figure(result, 'Cash in hand')).toBeCloseTo(20_700, 6);
    expect(figure(result, 'Tax as a share')).toBeCloseTo(31, 6);
    const real = (30_000 * Math.pow(1.09, 25)) / Math.pow(1.05, 25);
    expect(figure(result, 'Worth at retirement if left alone')).toBeCloseTo(real, 4);
    expect(figure(result, 'Given up at retirement for each R100')).toBeCloseTo(
      (real / 20_700) * 100,
      4,
    );
  });

  it('charges both rates when the withdrawal crosses a bracket', () => {
    const result = twoPot.compute({ ...twoPot.defaults, taxableIncome: 520_000 });
    // R10,200 at 31%, R19,800 at 36%.
    expect(figure(result, 'Tax on the withdrawal')).toBeCloseTo(10_200 * 0.31 + 19_800 * 0.36, 6);
  });

  it('does not allow less than the minimum', () => {
    expect(twoPot.problem({ ...twoPot.defaults, withdrawal: 1_999 })).toMatch(/R2,000/);
    expect(twoPot.problem({ ...twoPot.defaults, withdrawal: 2_000 })).toBeNull();
  });
});

describe('preserve or cash out', () => {
  it('works the tax on cashing out and the value preserved', () => {
    const result = preservation.compute(preservation.defaults);
    expect(figure(result, 'Tax on cashing out')).toBeCloseTo(145_710, 6);
    expect(figure(result, 'Cash in hand')).toBeCloseTo(654_290, 6);
    const growth = Math.pow(1.09, 25) / Math.pow(1.05, 25);
    expect(figure(result, 'Worth at retirement if preserved')).toBeCloseTo(800_000 * growth, 3);
    expect(row(result, 0, 'At retirement')[1]).toBeCloseTo(654_290 * growth, 3);
    expect(row(result, 0, 'At retirement')[2]).toBeCloseTo(800_000 * growth, 3);
  });

  it('pushes a second withdrawal into the higher bands', () => {
    const result = preservation.compute({
      ...preservation.defaults,
      cashAmount: 100_000,
      earlierLumpSums: 726_000,
    });
    expect(figure(result, 'Tax as a share')).toBeCloseTo(27, 6);
  });
});

describe('retirement annuity tax benefit', () => {
  it('works the saving at the marginal rate by hand', () => {
    // Limit 27.5% × R900,000 = R247,500; R90,000 already used.
    // R60,000 more comes off income taxed at 39%: R23,400.
    const result = ra.compute(ra.defaults);
    expect(row(result, 0, 'Deduction limit')[1]).toBeCloseTo(247_500, 6);
    expect(figure(result, 'Tax saved in the year')).toBeCloseTo(23_400, 6);
    expect(figure(result, 'Real cost a month')).toBeCloseTo(3_050, 6);
    expect(figure(result, 'Tax back on each rand')).toBeCloseTo(39, 6);
    expect(figure(result, 'Room left under the limit')).toBeCloseTo(97_500, 6);
  });

  it('deducts only up to the limit and carries the rest forward', () => {
    const result = ra.compute({ ...ra.defaults, contributionMonthly: 20_000 });
    expect(figure(result, 'Deductible this year')).toBeCloseTo(157_500, 6);
    expect(result.notes.join(' ')).toContain('R82,500 of the new contribution is above the limit');
    expect(figure(result, 'Room left under the limit')).toBe(0);
  });

  it('stops at the R430,000 cap on a large income', () => {
    const result = ra.compute({ ...ra.defaults, taxableIncome: 3_000_000, existingMonthly: 0 });
    expect(row(result, 0, 'Deduction limit')[1]).toBe(430_000);
  });
});

describe('cost of delay', () => {
  it('matches the annuity formula when the saving stays level', () => {
    const values = { ...delay.defaults, contributionEscalation: 0, inflation: 0 };
    const i = Math.pow(1.09, 1 / 12) - 1;
    const fv = (months: number) => (3_000 * (Math.pow(1 + i, months) - 1)) / i;
    const result = delay.compute(values);
    expect(figure(result, 'Starting now')).toBeCloseTo(fv(360), 2);
    expect(figure(result, 'Starting in 5 years')).toBeCloseTo(fv(300), 2);
    expect(figure(result, 'Cost of waiting')).toBeCloseTo(fv(360) - fv(300), 2);
    // Saving the catch-up amount for the shorter term reaches the same total.
    const catchUp = figure(result, 'Saving a month to catch up');
    expect((catchUp * (Math.pow(1 + i, 300) - 1)) / i).toBeCloseTo(fv(360), 2);
  });

  it('costs more than the saving skipped', () => {
    const result = delay.compute(delay.defaults);
    const lost = figure(result, 'Cost of waiting');
    expect(lost).toBeGreaterThan(0);
    expect(figure(result, 'Share of the final amount lost')).toBeGreaterThan(0);
    expect(figure(result, 'Share of the final amount lost')).toBeLessThan(100);
    // Year 0 of the table is starting now: nothing given up.
    expect(result.tables[0].rows[0][2]).toBeCloseTo(0, 6);
    expect(result.tables[0].rows[5][2]).toBeCloseTo(lost, 4);
  });

  it('needs a delay shorter than the term', () => {
    expect(delay.problem({ ...delay.defaults, delayYears: 30 })).toMatch(/shorter/);
  });
});
