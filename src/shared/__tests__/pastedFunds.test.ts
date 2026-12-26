import { describe, expect, it } from 'vitest';

import type { Fund } from '../funds/fund';
import {
  figuresRequest,
  fundForRow,
  fundIndex,
  parsePastedFigures,
  PASTED_ROWS_MAX,
  readingForRow,
} from '../funds/pasted';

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

const HEADER =
  'fund, isin, sheet_date, sheet_link, return_1y, return_3y, return_5y, return_10y, return_since_inception, inception_date, annual_fee, equity, bonds, property, cash, other, offshore';

describe('figuresRequest', () => {
  it('lists each fund, and names the columns its own reader takes', () => {
    const request = figuresRequest([FUND]);
    expect(request).toContain(HEADER);
    expect(request).toContain(
      '"Allan Gray Balanced Fund", ZAE000001012, A, 2026-10-31, https://example.com/oct.pdf',
    );
  });
});

describe('parsePastedFigures', () => {
  it('reads a reply with a sentence and a code fence around the table', () => {
    const { rows, refused } = parsePastedFigures(
      [
        'Here are the updated figures, from each manager:',
        '```csv',
        HEADER,
        '"Balanced, Allan Gray", ZAE000001012, 2026-11-30, https://example.com/nov.pdf, 14.2%, −1.5, 9.6, n/a, 14.1, 1999-10-01, 1.42, 62, 18, 3, 9, 8, 29',
        '```',
        'One fund had no newer sheet, so it is left out.',
      ].join('\n'),
    );
    expect(refused).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      line: 4,
      fund: 'Balanced, Allan Gray',
      isin: 'ZAE000001012',
      sheetLink: 'https://example.com/nov.pdf',
      reading: {
        factSheetDate: '2026-11-30',
        annualCost: 1.42,
        returns: { y1: 14.2, y3: -1.5, y5: 9.6, y10: null, si: 14.1 },
      },
      mix: { equity: 62, bonds: 18, property: 3, cash: 9, other: 8 },
      offshore: 29,
    });
  });

  it('reads a Markdown table and a tab-separated one', () => {
    const markdown =
      '| isin | sheet_date | return_1y |\n|---|---|---|\n| ZAE000001012 | 2026-11-30 | 14.2 |';
    const tabs = 'isin\tsheet_date\treturn_1y\nZAE000001012\t2026-11-30\t14.2';
    for (const text of [markdown, tabs]) {
      const { rows, refused } = parsePastedFigures(text);
      expect(refused).toEqual([]);
      expect(rows[0]).toMatchObject({
        isin: 'ZAE000001012',
        mix: null,
        reading: { returns: { y1: 14.2 } },
      });
    }
  });

  it('refuses a line whose values do not line up with the columns', () => {
    // An unquoted comma in the name would move every figure one column on.
    const { rows, refused } = parsePastedFigures(
      'fund, isin, sheet_date, return_1y\nBalanced, A, ZAE000001012, 2026-11-30, 14.2',
    );
    expect(rows).toEqual([]);
    expect(refused[0].reason).toBe('The line has 5 values for 4 columns.');
  });

  it('refuses words where a figure belongs, rather than reading them as missing', () => {
    const { rows, refused } = parsePastedFigures(
      'isin, sheet_date, return_1y\nZAE000001012, 2026-11-30, about 14',
    );
    expect(rows).toEqual([]);
    expect(refused).toEqual([
      { line: 2, fund: 'ZAE000001012', reason: 'Not a number: return_1y is “about 14”.' },
    ]);
  });

  it('says so when there is no table, an empty one, or far too long a one', () => {
    expect(parsePastedFigures('I could not open the links.').refused).toHaveLength(1);
    expect(parsePastedFigures('isin, sheet_date\n').refused[0].reason).toMatch(/no funds/);
    const long = [
      'isin, sheet_date',
      ...Array(PASTED_ROWS_MAX + 5).fill('ZAE000001012, 2026-11-30'),
    ];
    const read = parsePastedFigures(long.join('\n'));
    expect(read.rows).toHaveLength(PASTED_ROWS_MAX);
    expect(read.refused).toHaveLength(1);
  });
});

describe('fundForRow', () => {
  const row = parsePastedFigures(
    'fund, isin, sheet_date\nAllan Gray Balanced Fund, ZAE000001012, 2026-11-30',
  ).rows[0];

  it('finds the fund by ISIN, or by name', () => {
    expect(fundForRow(fundIndex([FUND]), { ...row, fund: 'AG Balanced' })).toBe(FUND);
    const noIsin = { ...FUND, isin: null };
    expect(fundForRow(fundIndex([noIsin]), row)).toBe(noIsin);
  });

  it('refuses a mistyped ISIN and a fund the library lacks', () => {
    expect(fundForRow(fundIndex([FUND]), { ...row, isin: 'ZAE000001013' })).toEqual({
      reason: 'ZAE000001013 is not an ISIN.',
    });
    expect(fundForRow(fundIndex([]), row)).toEqual({ reason: 'Not in the fund library.' });
  });

  it('keeps the fund’s mix where the table has none', () => {
    expect(readingForRow(FUND, row)).toMatchObject({ mix: FUND.mix, offshore: 28 });
  });
});
