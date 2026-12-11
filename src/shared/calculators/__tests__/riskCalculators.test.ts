/**
 * The risk calculators. Life, disability and severe illness run on the Risk
 * Planning FNA's engine; the figures here are worked out by hand from the
 * method, not by calling the engine again.
 */
import { describe, expect, it } from 'vitest';
import { businessAssuranceCalculator as business } from '../risk/businessAssurance';
import { disabilityCoverCalculator as disability } from '../risk/disabilityCover';
import { funeralCoverCalculator as funeral } from '../risk/funeralCover';
import { lifeCoverCalculator as life } from '../risk/lifeCover';
import { severeIllnessCalculator as illness } from '../risk/severeIllness';
import { visibleFields, type CalculatorResult } from '../types';

const figure = (result: CalculatorResult, label: string) => {
  const found = result.figures.find((f) => f.label.startsWith(label));
  if (!found) throw new Error(`No figure "${label}"`);
  return found.value;
};
const meta = (result: CalculatorResult, label: string) =>
  result.figures.find((f) => f.label.startsWith(label))?.meta;
const row = (result: CalculatorResult, table: number, label: string) => {
  const found = result.tables[table].rows.find((r) => String(r[0]).startsWith(label));
  if (!found) throw new Error(`No row "${label}"`);
  return found;
};

/** Present value of `years` yearly payments in advance, growing at g, discounted at i. */
const annuity = (payment: number, years: number, i: number, g: number) => {
  const v = (1 + g) / (1 + i);
  return (payment * (1 - Math.pow(v, years))) / (1 - v);
};

describe('life cover need', () => {
  it('works the capital need by hand', () => {
    // Income to replace: spending R480,000 less the spouse's R180,000 a year.
    // Each row is shown in whole rands, and the need is built from the rows.
    const incomeCapital = Math.round(annuity(300_000, 18, 0.1, 0.06));
    const educationCapital = Math.round(annuity(72_000, 18, 0.1, 0.08));
    // Debts, R100,000 funeral, and 4.025% of (R3.5m − R1.8m).
    const immediate = 1_800_000 + 100_000 + 68_425;
    const need = immediate + incomeCapital + educationCapital - 300_000;

    const result = life.compute(life.defaults);
    expect(row(result, 0, 'Estate costs')[1]).toBe(68_425);
    expect(row(result, 0, 'Capital to replace the income')[1]).toBe(incomeCapital);
    expect(row(result, 0, 'Capital for education')[1]).toBe(educationCapital);
    expect(figure(result, 'Capital the family needs')).toBe(need);
    expect(figure(result, 'Cover shortfall')).toBe(need - 1_500_000);
    expect(figure(result, 'Income to replace')).toBe(300_000);
  });

  it('never replaces more than the client’s own income', () => {
    const result = life.compute({ ...life.defaults, householdExpenses: 90_000 });
    expect(figure(result, 'Income to replace')).toBe(540_000);
  });

  it('works from a share of income when no spending is given, and shows that share', () => {
    const values = { ...life.defaults, householdExpenses: 0 };
    const result = life.compute(values);
    expect(figure(result, 'Income to replace')).toBeCloseTo(540_000 * 0.75, 6);
    expect(visibleFields(life.fields, values).map((f) => f.key)).toContain(
      'incomeReplacementRatio',
    );
    expect(visibleFields(life.fields, life.defaults).map((f) => f.key)).not.toContain(
      'incomeReplacementRatio',
    );
    // Hidden, the share cannot block the calculation; shown, it is checked.
    expect(life.problem({ ...life.defaults, incomeReplacementRatio: 400 })).toBeNull();
    expect(life.problem({ ...values, incomeReplacementRatio: 400 })).not.toBeNull();
  });

  it('needs only immediate capital when no one depends on the income', () => {
    const result = life.compute({ ...life.defaults, yearsOfSupport: 0, liquidAssets: 0 });
    expect(figure(result, 'Capital the family needs')).toBeCloseTo(1_968_425, 6);
    expect(figure(result, 'Income to replace')).toBe(0);
    expect(result.notes.join(' ')).toContain('no one depending on the income');
  });

  it('reports cover above the need', () => {
    const result = life.compute({ ...life.defaults, existingCover: 20_000_000 });
    // The same label as a shortfall, so two saved scenarios line up row by row.
    expect(figure(result, 'Cover shortfall')).toBe(0);
    expect(meta(result, 'Cover shortfall')).toMatch(/^R[\d,]+ more cover than the need$/);
  });

  it('builds the need from the rows as shown, so the table adds up to the rand', () => {
    const cases = [
      life.defaults,
      { ...life.defaults, investmentReturn: 9.3, incomeEscalation: 5.7, educationInflation: 7.1 },
      { ...life.defaults, liquidAssets: 123_457, existingCover: 2_345_679, yearsOfSupport: 7 },
      { ...life.defaults, existingCover: 9_000_000 },
    ];
    for (const values of cases) {
      const result = life.compute(values);
      const amount = (label: string) => Number(row(result, 0, label)[1]);
      for (const r of result.tables[0].rows) expect(Number.isInteger(r[1])).toBe(true);
      const total =
        amount('Debts to clear') +
        amount('Funeral') +
        amount('Estate costs') +
        amount('Capital to replace') +
        amount('Capital for education');
      expect(amount('Total capital needed')).toBe(total);
      expect(amount('Capital the family needs')).toBe(total + amount('Less: cash'));
      expect(figure(result, 'Capital the family needs')).toBe(amount('Capital the family needs'));
      const gap = amount('Capital the family needs') + amount('Less: life cover');
      expect(figure(result, 'Cover shortfall')).toBe(Math.max(0, gap));
      const last = result.tables[0].rows.at(-1)!;
      expect(Number(last[1])).toBe(Math.abs(gap));
    }
  });

  it('does not talk of drawing capital down over no years', () => {
    const result = life.compute({ ...life.defaults, yearsOfSupport: 0 });
    expect(result.notes.join(' ')).not.toContain('0 years');
  });
});

describe('disability and income protection need', () => {
  it('works the lump sum and the monthly income by hand', () => {
    // R540,000 a year for 25 years, less R240,000 a year of income protection
    // rising at the same 6%, plus R500,000 of once-off costs. Each row is
    // shown in whole rands, and the lump sum is built from the rows.
    const lost = Math.round(annuity(540_000, 25, 0.1, 0.06));
    const offset = Math.round(annuity(240_000, 25, 0.1, 0.06));
    const need = lost - offset + 500_000;

    const result = disability.compute(disability.defaults);
    expect(row(result, 0, 'Income lost over 25 years')[1]).toBe(lost);
    expect(row(result, 0, 'Less: value of income protection')[1]).toBe(-offset);
    expect(figure(result, 'Lump sum needed')).toBe(need);
    expect(figure(result, 'Lump-sum shortfall')).toBe(need - 1_000_000);
    expect(figure(result, 'Income protection needed')).toBe(45_000);
    expect(figure(result, 'Income protection shortfall')).toBe(25_000);
    expect(figure(result, 'Temporary income shortfall')).toBe(25_000);
  });

  it('values a level benefit at less than one that rises with inflation', () => {
    const level = disability.compute({ ...disability.defaults, permanentEscalation: 'level' });
    expect(row(level, 0, 'Less: value of income protection')[1]).toBe(
      -Math.round(annuity(240_000, 25, 0.1, 0)),
    );
    const fixed = disability.compute({ ...disability.defaults, permanentEscalation: 'fixed-3' });
    expect(row(fixed, 0, 'Less: value of income protection')[1]).toBe(
      -Math.round(annuity(240_000, 25, 0.1, 0.03)),
    );
  });

  it('asks how the benefit increases only when there is one', () => {
    const none = { ...disability.defaults, existingPermanentIncome: 0 };
    expect(visibleFields(disability.fields, none).map((f) => f.key)).not.toContain(
      'permanentEscalation',
    );
  });

  it('warns above the income insurers usually cover', () => {
    const result = disability.compute({ ...disability.defaults, netMonthlyIncome: 200_000 });
    expect(result.notes.join(' ')).toContain('more than insurers usually cover');
  });

  it('needs a retirement age after the current age', () => {
    expect(disability.problem({ ...disability.defaults, retirementAge: 40 })).toMatch(
      /retirement age/,
    );
  });
});

describe('severe illness cover need', () => {
  it('uses three years of income between R500,000 and R1.5 million', () => {
    const result = illness.compute(illness.defaults);
    expect(figure(result, 'Cover needed')).toBe(2_160_000);
    expect(figure(result, 'Cover shortfall')).toBe(1_660_000);
    expect(figure(result, 'Years of income covered')).toBe(3);
    expect(result.tables[0].rows).toEqual([
      ['Up to R500,000', 2],
      ['Above R500,000, up to R1,500,000', 3],
      ['Above R1,500,000', 5],
    ]);
  });

  it('puts an income on a band edge in the lower band', () => {
    const edge = illness.compute({ grossMonthlyIncome: 500_000 / 12, existingCover: 0 });
    expect(figure(edge, 'Years of income covered')).toBe(2);
    const high = illness.compute({ grossMonthlyIncome: 200_000, existingCover: 20_000_000 });
    expect(figure(high, 'Cover needed')).toBe(12_000_000);
    expect(figure(high, 'Cover shortfall')).toBe(0);
    expect(meta(high, 'Cover shortfall')).toBe('R8,000,000 more cover than the need');
  });
});

describe('funeral and final expenses', () => {
  it('adds the costs and three months of expenses', () => {
    const result = funeral.compute(funeral.defaults);
    expect(figure(result, 'Cash needed')).toBe(195_000);
    expect(figure(result, 'Funeral and memorial')).toBe(90_000);
    expect(figure(result, 'Living costs to bridge')).toBe(105_000);
    expect(figure(result, 'Cash shortfall')).toBe(115_000);
    expect(result.headline).toContain('first 3 months');
  });

  it('says when what is in place covers it', () => {
    const result = funeral.compute({
      ...funeral.defaults,
      funeralCover: 250_000,
      monthsToBridge: 1,
    });
    expect(figure(result, 'Cash shortfall')).toBe(0);
    expect(meta(result, 'Cash shortfall')).toBe('R155,000 to spare');
    expect(result.headline).toContain('first month');
  });

  it('words a funeral with no months to bridge', () => {
    const result = funeral.compute({ ...funeral.defaults, monthsToBridge: 0 });
    expect(result.headline).not.toContain('0 months');
    expect(result.headline).toContain('for the funeral');
  });

  it('needs a cost to work on', () => {
    expect(
      funeral.problem({
        ...funeral.defaults,
        funeral: 0,
        memorial: 0,
        gathering: 0,
        monthsToBridge: 0,
      }),
    ).not.toBeNull();
  });
});

describe('business assurance', () => {
  it('sizes each cover and its shortfall', () => {
    const result = business.compute(business.defaults);
    expect(figure(result, 'Buy-and-sell cover needed')).toBe(6_000_000);
    expect(figure(result, 'Key person cover needed')).toBe(3_300_000);
    expect(figure(result, 'Contingent liability cover needed')).toBe(2_500_000);
    expect(figure(result, 'Cover still to arrange')).toBe(8_800_000);
    expect(row(result, 0, 'Total')).toEqual(['Total', 11_800_000, 3_000_000, 8_800_000]);
  });

  it('does not set too much of one cover against too little of another', () => {
    const result = business.compute({ ...business.defaults, buyAndSellCover: 10_000_000 });
    expect(row(result, 0, 'Buy and sell')[3]).toBe(0);
    expect(figure(result, 'Cover still to arrange')).toBe(5_800_000);
  });

  it('takes a part year to replace a key person', () => {
    const result = business.compute({ ...business.defaults, yearsToReplace: 1.5 });
    expect(figure(result, 'Key person cover needed')).toBe(2_550_000);
    expect(business.fields.find((f) => f.key === 'yearsToReplace')?.decimals).toBe(1);
  });
});
