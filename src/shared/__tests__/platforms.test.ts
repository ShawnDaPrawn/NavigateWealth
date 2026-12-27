import { describe, expect, it } from 'vitest';

import type { Fund } from '../funds/fund';
import {
  comparePlatformList,
  libraryName,
  parseListedClass,
  readPlatformList,
  splitShareClass,
  type ListedFund,
  type PlatformLink,
} from '../funds/platforms';

const HEADER = ['Fund code', 'Fund name', 'Management company', 'ISIN', 'TER', 'TIC', 'Currency'];
const line = (name: string, isin: string, tic = '1.52%', currency = 'ZAR') => [
  'X1',
  name,
  'Allan Gray',
  isin,
  '1.10%',
  tic,
  currency,
];

describe('splitShareClass', () => {
  it.each([
    ['Coronation Top 20 Fund (P)', 'Coronation Top 20 Fund', 'P'],
    ['Allan Gray Balanced Fund Class A', 'Allan Gray Balanced Fund', 'A'],
    ['Ninety One Opportunity Fund - B4', 'Ninety One Opportunity Fund', 'B4'],
    ['iShares Developed World Index Fund (IE)', 'iShares Developed World Index Fund (IE)', null],
    ['Satrix Top 40', 'Satrix Top 40', null],
  ])('reads %s', (given, name, shareClass) => {
    expect(splitShareClass(given)).toEqual({ name, shareClass });
  });
});

describe('readPlatformList', () => {
  it('finds the table under a title, passes over headings, and prefers the TIC to the TER', () => {
    const list = readPlatformList([
      ['Allan Gray platform funds'],
      [],
      HEADER,
      ['South African equity'],
      line('Allan Gray Balanced Fund (A)', 'zae 0000 01012'),
      line('Coronation Top 20 Fund (P)', 'ZAE000001020', 'n/a'),
    ]);
    expect(list?.refused).toEqual([]);
    expect(list?.funds).toEqual([
      expect.objectContaining({
        name: 'Allan Gray Balanced Fund (A)',
        manager: 'Allan Gray',
        isin: 'ZAE000001012',
        shareClass: 'A',
        currency: 'ZAR',
        annualCost: 1.52,
      }),
      expect.objectContaining({ shareClass: 'P', annualCost: null }),
    ]);
  });

  it('reads costs stored as fractions as percentages', () => {
    const list = readPlatformList([
      ['Fund', 'ISIN', 'TIC'],
      ['Fund One', 'ZAE000001012', '0.0152'],
      ['Fund Two', 'ZAE000001020', '0.004'],
    ]);
    expect(list?.funds.map((f) => f.annualCost)).toEqual([1.52, 0.4]);
  });

  it('takes the unit from the heading, and leaves out costs that could be either', () => {
    const costs = (heading: string, ...cells: string[]) =>
      readPlatformList([
        ['Fund', 'ISIN', heading],
        ['Fund One', 'ZAE000001012', cells[0]],
        ['Fund Two', 'ZAE000001020', cells[1]],
      ])?.funds.map((f) => f.annualCost);
    // Two cheap index funds: 0.05% and 0.07%, not 5% and 7%.
    expect(costs('TIC (%)', '0.05', '0.07')).toEqual([0.05, 0.07]);
    expect(costs('TER percent', '0.0152', '0.07')).toEqual([0.015, 0.07]);
    expect(costs('TIC', '0.05', '0.07')).toEqual([null, null]);
  });

  it.each(['ISIN Code', 'ISIN ID', 'ISIN'])('finds the ISINs under “%s”', (heading) => {
    const list = readPlatformList([
      ['Fund name', heading, 'Currency code'],
      ['World Fund', 'IE0000001101', 'USD'],
    ]);
    expect(list).toEqual({
      funds: [expect.objectContaining({ isin: 'IE0000001101', currency: 'USD' })],
      refused: [],
    });
  });

  it('says which lines it left out, and never guesses a currency', () => {
    const list = readPlatformList([
      HEADER,
      line('No Number Fund', ''),
      line('Mistyped Fund', 'ZAE000001013'),
      line('World Fund', 'IE0000001101', '1%', ''),
      line('World Fund USD', 'IE0000001119', '1%', ''),
    ]);
    expect(list?.funds.map((f) => [f.name, f.currency])).toEqual([['World Fund USD', 'USD']]);
    expect(list?.refused).toEqual([
      { line: 2, fund: 'No Number Fund', reason: 'No ISIN.' },
      { line: 3, fund: 'Mistyped Fund', reason: 'ZAE000001013 is not an ISIN.' },
      {
        line: 4,
        fund: 'World Fund',
        reason: 'A foreign fund, and the list gives no currency.',
        isin: 'IE0000001101',
      },
    ]);
  });

  it('is null for a sheet with no ISIN column', () => {
    expect(
      readPlatformList([
        ['Fund', 'Price'],
        ['Fund One', '12'],
      ]),
    ).toBeNull();
  });
});

const fund = (id: string, change: Partial<Fund> = {}) =>
  ({
    id,
    name: 'Allan Gray Balanced Fund',
    isin: 'ZAE000001012',
    currency: 'ZAR',
    archived: false,
    onWebsite: false,
    ...change,
  }) as Fund;
const listed = (name: string, isin: string, change: Partial<ListedFund> = {}): ListedFund => ({
  name,
  isin,
  manager: null,
  category: null,
  currency: 'ZAR',
  shareClass: splitShareClass(name).shareClass,
  annualCost: null,
  sheetUrl: null,
  ...change,
});
const link = (platform: string, isin: string, fundId: string): PlatformLink => ({
  platform,
  isin,
  fundId,
  shareClass: null,
  annualCost: null,
  seenOn: '2026-11-30',
});

describe('comparePlatformList', () => {
  it('matches on ISIN, asks about a lookalike, and groups the classes of a new fund', () => {
    const result = comparePlatformList(
      [
        listed('AG Balanced', 'ZAE000001012'),
        listed('Allan Gray Balanced (C)', 'ZAE000001020'),
        listed('Coronation Top 20 Fund (P)', 'ZAE000001038'),
        listed('Coronation Top 20 Fund (A)', 'ZAE000001046'),
      ],
      'INN8',
      [fund('f1')],
      [],
    );
    expect(result.known.map((k) => k.fund.id)).toEqual(['f1']);
    expect(result.alike.map((a) => [a.fund.id, a.classes[0].isin])).toEqual([
      ['f1', 'ZAE000001020'],
    ]);
    expect(result.fresh).toHaveLength(1);
    expect(result.fresh[0].classes.map((c) => c.shareClass)).toEqual(['A', 'P']);
    expect(libraryName(result.fresh[0].classes[0])).toBe('Coronation Top 20 Fund');
  });

  it('does not ask again about a class settled before, on any platform', () => {
    const result = comparePlatformList(
      [listed('Allan Gray Balanced (C)', 'ZAE000001020')],
      'INN8',
      [fund('f1')],
      [link('Sanlam', 'ZAE000001020', 'f1')],
    );
    expect(result.known).toHaveLength(1);
    expect(result.alike).toEqual([]);
  });

  it('does not take a rand feeder for a class of the dollar fund', () => {
    const result = comparePlatformList(
      [listed('Orbis Global Equity Fund', 'ZAE000001020')],
      'INN8',
      [fund('f1', { name: 'Orbis Global Equity Fund', isin: 'IE0000001101', currency: 'USD' })],
      [],
    );
    expect(result.fresh).toHaveLength(1);
  });

  it('does not count a fund as gone when its line is there but was left out', () => {
    const library = [fund('f1', { name: 'World Fund', isin: 'IE0000001101', currency: 'USD' })];
    const links = [link('INN8', 'IE0000001101', 'f1')];
    expect(comparePlatformList([], 'INN8', library, links, ['IE0000001101']).gone).toEqual([]);
    expect(comparePlatformList([], 'INN8', library, links).gone).toHaveLength(1);
  });

  it('lists what has left this platform, and where else it is', () => {
    const result = comparePlatformList(
      [listed('Allan Gray Balanced (C)', 'ZAE000001020')],
      'INN8',
      [
        fund('f1'),
        fund('f2', { name: 'Two', isin: null }),
        fund('f3', { name: 'Three', isin: null }),
      ],
      [
        link('INN8', 'ZAE000001020', 'f1'),
        link('INN8', 'ZAE000001012', 'f1'),
        link('INN8', 'ZAE000001038', 'f2'),
        link('Sanlam', 'ZAE000001038', 'f2'),
        link('INN8', 'ZAE000001046', 'f3'),
        link('Sanlam', 'ZAE000001053', 'f3'),
        link('Sygnia', 'ZAE000001061', 'f3'),
      ],
    );
    expect(result.gone.map((g) => [g.fund.id, g.elsewhere])).toEqual([
      ['f1', ['INN8']],
      ['f2', ['Sanlam']],
      ['f3', ['Sanlam', 'Sygnia']],
    ]);
  });
});

it.each([
  [{ isin: 'ZAE000001012', shareClass: 'A', annualCost: 1.5 }, true],
  [{ isin: 'ZAE000001012' }, true],
  [{ isin: 'ZAE000001013' }, false],
  [{ isin: 'ZAE000001012', annualCost: '1.5' }, false],
  [{ isin: 'ZAE000001012', shareClass: 'x'.repeat(21) }, false],
  [null, false],
])('checks a class as sent: %j', (raw, ok) => {
  expect(parseListedClass(raw) !== null).toBe(ok);
});
