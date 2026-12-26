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
        isin: null,
        shareClass: null,
        currency: 'ZAR',
        inceptionDate: null,
        mix: MIX,
        offshore: 29,
        annualCost: 1.42,
        factSheetDate: '2026-09-30',
        factSheetUrl: null,
        returns: { y1: null, y3: null, y5: null, y10: null, si: null },
      },
    });
  });

  it('keeps the fact sheet link and the returns, losses included', () => {
    const parsed = parseFundInput({
      name: 'Coronation Balanced Plus',
      factSheetUrl: ' https://www.coronation.com/fact-sheets/balanced-plus.pdf ',
      returns: { y1: '14.2%', y3: -3.5, y5: '9', y10: '', si: null },
    });
    expect(parsed.ok && parsed.value).toMatchObject({
      factSheetUrl: 'https://www.coronation.com/fact-sheets/balanced-plus.pdf',
      returns: { y1: 14.2, y3: -3.5, y5: 9, y10: null, si: null },
    });
  });

  // Codex review on #798: the database accepts only a link starting "https://"
  // in lower case, so a link the form accepts must be stored in that form.
  it('stores the link as the browser reads it, so the database takes what the form takes', () => {
    const parsed = parseFundInput({
      name: 'Fund',
      factSheetUrl: 'HTTPS://Example.COM/Fact Sheets/sheet.pdf',
    });
    expect(parsed.ok && parsed.value.factSheetUrl).toBe(
      'https://example.com/Fact%20Sheets/sheet.pdf',
    );
    // 181 characters as typed, 501 once each space is written %20: too long to store.
    const long = parseFundInput({
      name: 'Fund',
      factSheetUrl: `https://example.com/${' '.repeat(160)}x`,
    });
    expect(long.ok).toBe(false);
  });

  it.each([
    'http://example.com/sheet.pdf',
    'ftp://example.com/sheet.pdf',
    'https://user:secret@example.com/sheet.pdf',
    'https://localhost/sheet.pdf',
    'not a link',
    `https://example.com/${'a'.repeat(500)}`,
  ])('refuses %s as a fact sheet link', (factSheetUrl) => {
    const parsed = parseFundInput({ name: 'Fund', factSheetUrl });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors.factSheetUrl).toBe('A secure web link (https://)');
  });

  it('keeps the ISIN, class, currency and inception date', () => {
    const parsed = parseFundInput({
      name: 'iShares Developed World',
      isin: ' ie00 0000 1713 ',
      shareClass: 'F2',
      currency: 'USD',
      inceptionDate: '2010-04-01',
      returns: { si: 10.6 },
    });
    expect(parsed.ok && parsed.value).toMatchObject({
      isin: 'IE0000001713',
      shareClass: 'F2',
      currency: 'USD',
      inceptionDate: '2010-04-01',
      returns: { si: 10.6 },
    });
  });

  it('refuses an ISIN with a wrong check digit, and a currency it does not know', () => {
    const parsed = parseFundInput({ name: 'Fund', isin: 'ZAE000001013', currency: 'RAND' });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(Object.keys(parsed.errors).sort()).toEqual(['currency', 'isin']);
  });

  it('refuses a return below -100% or above 200%', () => {
    const parsed = parseFundInput({
      name: 'Fund',
      returns: { y1: -101, y5: 250, y10: 'abc', si: null },
    });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(Object.keys(parsed.errors).sort()).toEqual(['y1', 'y10', 'y5']);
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
