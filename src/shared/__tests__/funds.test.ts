import { describe, expect, it } from 'vitest';

import { fundNameKey, isFactSheetStale, mixTotal, parseFundInput } from '../funds/fund';

const MIX = { equity: 62, bonds: 18, property: 3, cash: 9, other: 8 };

describe('parseFundInput', () => {
  it('cleans a fund as typed', () => {
    const parsed = parseFundInput({
      name: '  Allan   Gray Balanced ',
      manager: '',
      asisaCategory: 'SA Multi-Asset High Equity',
      mix: { ...MIX, equity: '62%' },
      offshore: '29',
      annualCost: 1.42,
      factSheetDate: '2026-09-30',
    });
    expect(parsed).toEqual({
      ok: true,
      value: {
        name: 'Allan Gray Balanced',
        manager: null,
        asisaCategory: 'SA Multi-Asset High Equity',
        mix: MIX,
        offshore: 29,
        annualCost: 1.42,
        factSheetDate: '2026-09-30',
      },
    });
  });

  it('accepts a fund with only a name, for figures to follow', () => {
    const parsed = parseFundInput({ name: 'Satrix Top 40' });
    expect(parsed.ok).toBe(true);
  });

  it('allows a point of rounding either side of 100%', () => {
    expect(parseFundInput({ name: 'Fund', mix: { ...MIX, other: 8.9 } }).ok).toBe(true);
    const off = parseFundInput({ name: 'Fund', mix: { ...MIX, other: 10 } });
    expect(off.ok).toBe(false);
    if (!off.ok) expect(off.errors.mix).toBe('The asset classes add up to 102%, not 100%');
  });

  it('names each field that is wrong', () => {
    const parsed = parseFundInput({
      name: 'A',
      mix: { equity: 120 },
      offshore: -1,
      annualCost: 12,
      factSheetDate: '2026-02-30',
    });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(Object.keys(parsed.errors).sort()).toEqual(
        ['annualCost', 'equity', 'factSheetDate', 'name', 'offshore'].sort(),
      );
    }
  });
});

describe('mixTotal', () => {
  it('adds the classes given and is null when none is', () => {
    expect(mixTotal(MIX)).toBe(100);
    expect(mixTotal({ equity: null, bonds: null, property: null, cash: null, other: null })).toBe(
      null,
    );
  });
});

describe('isFactSheetStale', () => {
  const today = new Date('2026-12-13T10:00:00Z');
  it('is out of date after six months, or with no date', () => {
    expect(isFactSheetStale('2026-09-30', today)).toBe(false);
    expect(isFactSheetStale('2026-06-13', today)).toBe(false);
    expect(isFactSheetStale('2026-06-12', today)).toBe(true);
    expect(isFactSheetStale(null, today)).toBe(true);
  });
});

describe('fundNameKey', () => {
  it('ignores case, spacing and punctuation', () => {
    expect(fundNameKey('Allan-Gray  BALANCED (A)')).toBe('allan gray balanced a');
  });
});
