import { describe, expect, it } from 'vitest';

import type { Fund } from '../funds/fund';
import {
  combineHoldings,
  contributionTotal,
  formatFundHoldingsText,
  hasFundHoldings,
  holdingShare,
  holdingsTotal,
  isFundHoldings,
  lookThrough,
  parseFundHoldings,
} from '../funds/holdings';
import { structuredFieldText } from '../policyFieldText';

function fund(
  id: string,
  mix: [number, number, number, number, number],
  offshore: number,
  cost: number,
): Fund {
  return {
    id,
    name: id,
    manager: null,
    asisaCategory: null,
    isin: null,
    shareClass: null,
    currency: 'ZAR',
    inceptionDate: null,
    mix: { equity: mix[0], bonds: mix[1], property: mix[2], cash: mix[3], other: mix[4] },
    offshore,
    annualCost: cost,
    factSheetDate: '2026-09-30',
    factSheetUrl: null,
    returns: { y1: null, y3: null, y5: null, y10: null, si: null },
    factSheetCheck: null,
    archived: false,
    onWebsite: false,
    updatedAt: '2026-12-13T00:00:00Z',
  };
}

const LIBRARY = new Map<string, Fund>([
  ['bal', fund('bal', [60, 20, 5, 10, 5], 30, 1.5)],
  ['eq', fund('eq', [100, 0, 0, 0, 0], 0, 1.0)],
]);

const HOLDINGS = {
  asAt: '2026-11-30',
  holdings: [
    { fundId: 'bal', name: 'Balanced', value: 750_000, contribution: 50 },
    { fundId: 'eq', name: 'Equity', value: 250_000, contribution: 50 },
  ],
};

describe('parseFundHoldings', () => {
  it('reads the saved object and its JSON, dropping blank rows', () => {
    const withBlank = { ...HOLDINGS, holdings: [...HOLDINGS.holdings, { name: '', value: null }] };
    expect(parseFundHoldings(withBlank)).toEqual(HOLDINGS);
    expect(parseFundHoldings(JSON.stringify(withBlank))).toEqual(HOLDINGS);
  });

  it('reads values typed as text and rejects anything that is not the saved shape', () => {
    expect(
      parseFundHoldings({
        asAt: 'soon',
        holdings: [{ name: 'X', value: 'R1,250', contribution: '40%' }],
      }),
    ).toEqual({
      asAt: null,
      holdings: [{ fundId: null, name: 'X', value: 1250, contribution: 40 }],
    });
    expect(parseFundHoldings('Allan Gray Balanced')).toEqual({ asAt: null, holdings: [] });
    expect(parseFundHoldings([{ name: 'X' }])).toEqual({ asAt: null, holdings: [] });
    expect(hasFundHoldings({ holdings: [] })).toBe(false);
    expect(isFundHoldings({ holdings: [] })).toBe(true);
  });
});

describe('totals and shares', () => {
  it('adds the values and contributions and gives each fund its share', () => {
    const total = holdingsTotal(HOLDINGS.holdings);
    expect(total).toBe(1_000_000);
    expect(contributionTotal(HOLDINGS.holdings)).toBe(100);
    expect(holdingShare(HOLDINGS.holdings[0], total)).toBe(75);
    expect(holdingShare({ fundId: null, name: 'X', value: null, contribution: null }, total)).toBe(
      null,
    );
    expect(holdingsTotal([{ fundId: null, name: 'X', value: null, contribution: null }])).toBe(
      null,
    );
  });
});

describe('lookThrough', () => {
  it('weights each fund by its value', () => {
    const look = lookThrough(HOLDINGS.holdings, LIBRARY)!;
    expect(look.mix.equity).toBeCloseTo(70);
    expect(look.mix.bonds).toBeCloseTo(15);
    expect(look.mix.cash).toBeCloseTo(7.5);
    expect(look.offshore).toBeCloseTo(22.5);
    expect(look.annualCost).toBeCloseTo(1.375);
    expect(look.coverage).toBe(100);
  });

  it('leaves out a fund the library does not know, and says how much it covers', () => {
    const look = lookThrough(
      [
        ...HOLDINGS.holdings,
        { fundId: null, name: 'Unknown', value: 1_000_000, contribution: null },
      ],
      LIBRARY,
    )!;
    expect(look.coverage).toBe(50);
    expect(look.mix.equity).toBeCloseTo(70);
    expect(look.annualCost).toBeCloseTo(1.375);
  });

  it('has nothing to say without values', () => {
    expect(
      lookThrough([{ fundId: 'bal', name: 'B', value: null, contribution: 100 }], LIBRARY),
    ).toBe(null);
  });
});

describe('one line of text', () => {
  it('names the funds, and the shared formatter knows funds from beneficiaries', () => {
    expect(formatFundHoldingsText(HOLDINGS)).toBe('2 funds: Balanced, Equity');
    expect(structuredFieldText(HOLDINGS)).toBe('2 funds: Balanced, Equity');
    expect(structuredFieldText([{ name: 'Maria', relationship: 'Spouse', share: 100 }])).toBe(
      'Maria, Spouse, 100%',
    );
    expect(structuredFieldText('plain')).toBe(null);
  });
});

describe('combineHoldings', () => {
  it('adds up the same fund across policies, by library id or by name, largest first', () => {
    const combined = combineHoldings([
      [HOLDINGS],
      [
        {
          asAt: '2026-12-01',
          holdings: [
            { fundId: 'eq', name: 'Equity', value: 600_000, contribution: 100 },
            { fundId: null, name: 'Private Portfolio', value: 50_000, contribution: null },
          ],
        },
        // A second funds field on the same policy, naming the typed fund again.
        { asAt: null, holdings: [{ fundId: null, name: 'private  portfolio', value: 25_000 }] },
      ],
      ['', null],
    ]);
    expect(combined.policies).toBe(2);
    expect(combined.from).toBe('2026-11-30');
    expect(combined.to).toBe('2026-12-01');
    expect(combined.holdings).toEqual([
      { fundId: 'eq', name: 'Equity', value: 850_000, contribution: null },
      { fundId: 'bal', name: 'Balanced', value: 750_000, contribution: null },
      { fundId: null, name: 'Private Portfolio', value: 75_000, contribution: null },
    ]);
    expect(holdingsTotal(combined.holdings)).toBe(1_675_000);
  });

  it('counts no policies when none holds funds', () => {
    expect(combineHoldings([[''], [{ holdings: [] }]])).toEqual({
      holdings: [],
      policies: 0,
      from: null,
      to: null,
    });
  });
});
