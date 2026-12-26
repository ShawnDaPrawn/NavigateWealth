import { describe, expect, it } from 'vitest';

import { approvedFund } from '../funds/draft';
import type { Fund } from '../funds/fund';

const FUND: Fund = {
  id: 'f1',
  name: 'Allan Gray Balanced Fund',
  manager: 'Allan Gray',
  asisaCategory: null,
  isin: 'ZAE000001012',
  shareClass: 'A',
  currency: 'ZAR',
  inceptionDate: '1999-10-01',
  mix: { equity: 60, bonds: 20, property: 3, cash: 9, other: 8 },
  offshore: 28,
  annualCost: 1.4,
  factSheetDate: '2026-10-31',
  factSheetUrl: 'https://example.com/oct.pdf',
  returns: { y1: 12, y3: 10, y5: 9, y10: null, si: 14 },
  factSheetCheck: null,
  archived: false,
  onWebsite: false,
  updatedAt: '2026-11-01T00:00:00Z',
};

describe('approvedFund', () => {
  const {
    id: _id,
    factSheetCheck: _c,
    archived: _a,
    onWebsite: _w,
    updatedAt: _u,
    ...input
  } = FUND;
  const draft = { ...input, factSheetDate: '2026-11-30', annualCost: 1.42 };

  const approve = (fund: Fund, figures = draft, linkWas = FUND.factSheetUrl) =>
    approvedFund(fund, figures, linkWas);

  it('takes the new figures and keeps an edit made while they waited', () => {
    const renamed = { ...FUND, name: 'Allan Gray Balanced', asisaCategory: 'SA High Equity' };
    expect(approve(renamed)).toEqual({
      input: {
        ...draft,
        name: 'Allan Gray Balanced',
        asisaCategory: 'SA High Equity',
      },
    });
  });

  it.each([
    ['archived', { archived: true }, /archived/],
    ['another share class', { isin: 'ZAE000004412' }, /ZAE000001012/],
    ['another currency', { currency: 'USD' as const }, /currency/],
    [
      'figures as new',
      { factSheetDate: '2026-11-30' },
      /already has the figures dated 30 Nov 2026/,
    ],
  ])('refuses a fund now %s', (_what, change, reason) => {
    const next = approve({ ...FUND, ...change });
    expect('reason' in next && next.reason).toMatch(reason);
  });

  it('refuses a fund moved to another class when no ISIN settles it', () => {
    const next = approve({ ...FUND, isin: null, shareClass: 'Class C' });
    expect('reason' in next && next.reason).toBe(
      'The figures are for class A; the fund is now class C.',
    );
    expect('input' in approve({ ...FUND, isin: null, shareClass: 'class a' })).toBe(true);
    expect('input' in approve({ ...FUND, shareClass: 'A1' })).toBe(true);
  });

  it('moves the link on with the figures, but keeps one corrected while they waited', () => {
    const newer = { ...draft, factSheetUrl: 'https://example.com/nov.pdf' };
    const link = (fund: Fund) => {
      const next = approve(fund, newer);
      return 'input' in next && next.input.factSheetUrl;
    };
    expect(link(FUND)).toBe('https://example.com/nov.pdf');
    expect(link({ ...FUND, factSheetUrl: 'https://example.com/right.pdf' })).toBe(
      'https://example.com/right.pdf',
    );
  });
});
