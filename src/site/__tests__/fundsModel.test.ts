import { describe, expect, it } from 'vitest';
import type { PublicFund } from '../../shared/funds/website';
import {
  countText,
  feeText,
  fundDetail,
  fundManagers,
  NO_FILTERS,
  regionCounts,
  returnText,
  sheetMonth,
  shownFunds,
} from '../sections/fundsModel';

const fund = (id: string, change: Partial<PublicFund> = {}): PublicFund => ({
  id,
  name: `Fund ${id}`,
  manager: 'Allan Gray',
  category: 'SA Equity General',
  shareClass: 'A',
  currency: 'ZAR',
  offshore: false,
  since: 1999,
  y1: 10,
  y3: 10,
  si: 10,
  annualFee: 1,
  sheetDate: '2026-11-30',
  sheetUrl: 'https://example.com/a.pdf',
  ...change,
});
const FUNDS = [
  fund('b', { y1: -2.4, annualFee: 1.5 }),
  fund('a', { y1: 14.2, y3: null, annualFee: 0.4 }),
  fund('c', { manager: '10X', offshore: true, currency: 'USD', category: null, y1: null }),
];
const ids = (list: PublicFund[]) => list.map((f) => f.id).join('');

describe('shownFunds', () => {
  it('starts by manager, then name', () => {
    expect(ids(shownFunds(FUNDS, NO_FILTERS, null))).toBe('cab');
  });

  it('starts with the funds that have figures', () => {
    const bare = { y1: null, y3: null, si: null, annualFee: null, sheetDate: null };
    const list = [fund('d', { ...bare, manager: '10X' }), ...FUNDS];
    expect(ids(shownFunds(list, NO_FILTERS, null))).toBe('cabd');
  });

  it('filters by region, manager and words in any order', () => {
    expect(ids(shownFunds(FUNDS, { ...NO_FILTERS, region: 'offshore' }, null))).toBe('c');
    expect(ids(shownFunds(FUNDS, { ...NO_FILTERS, region: 'onshore' }, null))).toBe('ab');
    expect(ids(shownFunds(FUNDS, { ...NO_FILTERS, manager: '10X' }, null))).toBe('c');
    expect(ids(shownFunds(FUNDS, { ...NO_FILTERS, search: ' equity  GRAY b' }, null))).toBe('b');
  });

  it('sorts either way and keeps a missing figure last', () => {
    const by = (key: 'name' | 'y1' | 'annualFee', up: boolean) =>
      ids(shownFunds(FUNDS, NO_FILTERS, { key, up }));
    expect(by('y1', false)).toBe('abc');
    expect(by('y1', true)).toBe('bac');
    expect(by('annualFee', true)).toBe('acb');
    expect(by('name', false)).toBe('cba');
  });
});

it('counts regions and managers', () => {
  expect(regionCounts(FUNDS)).toEqual({ all: 3, onshore: 2, offshore: 1 });
  expect(fundManagers(FUNDS)).toEqual([
    { name: '10X', funds: 1 },
    { name: 'Allan Gray', funds: 2 },
  ]);
});

it('writes figures, months and the line under a name', () => {
  expect([returnText(14.2), returnText(-2.4), returnText(0), returnText(null)]).toEqual([
    '14.2%',
    '−2.4%',
    '0.0%',
    '–',
  ]);
  expect([feeText(1.5), feeText(null)]).toEqual(['1.50%', '–']);
  expect(countText(1092)).toBe('1,092');
  expect(sheetMonth('2026-11-30')).toBe('Nov 2026');
  expect(fundDetail(FUNDS[0])).toBe('SA Equity General, class A');
  expect(fundDetail(FUNDS[2])).toBe('class A, US dollar');
});
