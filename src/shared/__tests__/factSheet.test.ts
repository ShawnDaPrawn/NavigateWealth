import { describe, expect, it } from 'vitest';

import {
  checkReading,
  namesAgree,
  unattendedProblems,
  type FactSheetReading,
} from '../funds/factSheet';
import type { Fund } from '../funds/fund';

const TODAY = new Date('2026-12-16T10:00:00Z');

const FUND: Fund = {
  id: 'f1',
  name: 'Allan Gray Balanced Fund',
  manager: 'Allan Gray',
  asisaCategory: 'SA Multi-Asset High Equity',
  isin: null,
  shareClass: null,
  currency: 'ZAR',
  inceptionDate: null,
  mix: { equity: 60, bonds: 20, property: 3, cash: 9, other: 8 },
  offshore: 28,
  annualCost: 1.4,
  factSheetDate: '2026-10-31',
  factSheetUrl: 'https://www.allangray.co.za/balanced.pdf',
  returns: { y1: 12, y3: 10, y5: 9, y10: 9.5, si: null },
  factSheetCheck: null,
  archived: false,
  onWebsite: false,
  updatedAt: '2026-11-01T00:00:00Z',
};

const READING: FactSheetReading = {
  fundName: 'Allan Gray Balanced Fund (Class A)',
  factSheetDate: '2026-11-30',
  isin: null,
  shareClass: null,
  currency: 'ZAR',
  inceptionDate: null,
  mix: { equity: 62, bonds: 18, property: 3, cash: 9, other: 8 },
  offshore: 29,
  annualCost: 1.42,
  returns: { y1: 14.2, y3: -1.5, y5: 9.6, y10: null, si: null },
};

describe('checkReading', () => {
  it('takes the new figures and keeps the library’s name, manager and category', () => {
    expect(checkReading(FUND, READING, TODAY)).toEqual({
      problems: [],
      notes: [],
      input: {
        name: 'Allan Gray Balanced Fund',
        manager: 'Allan Gray',
        asisaCategory: 'SA Multi-Asset High Equity',
        isin: null,
        shareClass: null,
        currency: 'ZAR',
        inceptionDate: null,
        mix: READING.mix,
        offshore: 29,
        annualCost: 1.42,
        factSheetDate: '2026-11-30',
        factSheetUrl: FUND.factSheetUrl,
        returns: READING.returns,
      },
    });
  });

  it('fills in the ISIN, class and inception date the library lacks, and keeps its own', () => {
    const reading = {
      ...READING,
      isin: 'ZAE0 0000 1012',
      shareClass: 'A',
      inceptionDate: '1999-10-01',
      returns: { ...READING.returns, si: 14.1 },
    };
    expect(checkReading(FUND, reading, TODAY).input).toMatchObject({
      isin: 'ZAE000001012',
      shareClass: 'A',
      inceptionDate: '1999-10-01',
      returns: { si: 14.1 },
    });
    // The same ISIN, so the same class, however the sheet words it.
    const known = {
      ...FUND,
      isin: 'ZAE000001012',
      shareClass: 'Retail',
      inceptionDate: '2000-01-01',
    };
    expect(checkReading(known, reading, TODAY).input).toMatchObject({
      shareClass: 'Retail',
      inceptionDate: '2000-01-01',
    });
  });

  it('refuses a sheet for another share class or another currency', () => {
    const fund = { ...FUND, isin: 'ZAE000004412' };
    const result = checkReading(fund, { ...READING, isin: 'ZAE000001012', currency: 'USD' }, TODAY);
    expect(result.input).toBeNull();
    expect(result.problems).toEqual([
      'The fact sheet is for ISIN ZAE000001012, another share class; the library has ZAE000004412.',
      'The fact sheet is in US dollar; the library has this fund in Rand.',
    ]);
  });

  it('refuses a sheet that names another share class when no ISIN settles it', () => {
    const fund = { ...FUND, shareClass: 'A' };
    const sheet = { ...READING, isin: 'ZAE000001012', shareClass: 'Class B' };
    const result = checkReading(fund, sheet, TODAY);
    expect(result.input).toBeNull();
    expect(result.problems).toEqual(['The fact sheet is for class B; the library has class A.']);
    // The library knows its ISIN, but the sheet does not give one.
    const other = checkReading({ ...fund, isin: 'ZAE000004412' }, { ...sheet, isin: null }, TODAY);
    expect(other.input).toBeNull();
    // The same class in other words.
    for (const shareClass of ['A', 'Class A', 'a class']) {
      expect(checkReading(fund, { ...sheet, shareClass }, TODAY).problems).toEqual([]);
    }
  });

  it('leaves out an ISIN or a date it misread rather than refusing the figures', () => {
    const result = checkReading(
      FUND,
      { ...READING, isin: 'ZAE000001013', inceptionDate: 'October 1999' },
      TODAY,
    );
    expect(result.problems).toEqual([]);
    expect(result.input).toMatchObject({ isin: null, inceptionDate: null });
  });

  it('leaves out a start date the returns are older than: it is the class’s, not theirs', () => {
    // Orbis Global Cautious, November 2026: returns since 2019, class from 2024.
    const reading = {
      ...READING,
      inceptionDate: '2024-02-29',
      returns: { y1: 6.5, y3: 12.6, y5: 8.7, y10: null, si: 6.5 },
    };
    const { input, notes } = checkReading(FUND, reading, TODAY);
    expect(input).toMatchObject({ inceptionDate: null, returns: reading.returns });
    expect(notes).toEqual([
      'The fact sheet gives a 5-year return but was read as starting on 29 Feb 2024, so the inception date was left out.',
    ]);
    const older = { ...reading, inceptionDate: '2021-11-30' };
    expect(checkReading(FUND, older, TODAY)).toMatchObject({
      input: { inceptionDate: '2021-11-30' },
      notes: [],
    });
  });

  it('points out a date inside a month, which is when a sheet was published', () => {
    const { input, notes } = checkReading(FUND, { ...READING, factSheetDate: '2026-12-14' }, TODAY);
    expect(input).toMatchObject({ factSheetDate: '2026-12-14' });
    expect(notes).toEqual([
      'The fact sheet was read as dated 14 Dec 2026, inside a month. Check that its figures run to that day.',
    ]);
    // The last working day of a month can be a few days before its end.
    const friday = { ...READING, factSheetDate: '2026-11-27' };
    expect(checkReading(FUND, friday, TODAY).notes).toEqual([]);
  });

  it('refuses a fact sheet for another fund', () => {
    const result = checkReading(
      { ...FUND, name: 'Coronation Balanced Plus' },
      { ...READING, fundName: 'Coronation Balanced Defensive' },
      TODAY,
    );
    expect(result.input).toBeNull();
    expect(result.problems).toEqual([
      'The fact sheet is for “Coronation Balanced Defensive”, not this fund.',
    ]);
  });

  it('refuses a reading with no fund name or no date', () => {
    const result = checkReading(FUND, { ...READING, fundName: null, factSheetDate: null }, TODAY);
    expect(result.input).toBeNull();
    expect(result.problems).toEqual([
      'The fact sheet does not name the fund.',
      'The fact sheet’s date could not be read.',
    ]);
  });

  it('refuses a fact sheet dated after today, or not newer than the library’s', () => {
    expect(checkReading(FUND, { ...READING, factSheetDate: '2027-01-31' }, TODAY).problems).toEqual(
      ['The fact sheet is dated 31 Jan 2027, after today.'],
    );
    expect(checkReading(FUND, { ...READING, factSheetDate: '2026-10-31' }, TODAY).problems).toEqual(
      ['The library already has the fact sheet dated 31 Oct 2026.'],
    );
    expect(checkReading(FUND, { ...READING, factSheetDate: '2026-09-30' }, TODAY).problems).toEqual(
      ['The fact sheet is dated 30 Sep 2026, older than the library’s 31 Oct 2026.'],
    );
  });

  it('takes the first fact sheet of a fund the library has no date for', () => {
    expect(checkReading({ ...FUND, factSheetDate: null }, READING, TODAY).problems).toEqual([]);
  });

  it('names figures the library would refuse', () => {
    const result = checkReading(
      FUND,
      {
        ...READING,
        returns: { ...READING.returns, y1: 400 },
      },
      TODAY,
    );
    expect(result.input).toBeNull();
    expect(result.problems).toEqual(['1 year return: a percentage from -100 to 200.']);
  });

  it('keeps the library’s asset mix when the sheet’s does not add up, and says so', () => {
    const reading = { ...READING, mix: { ...READING.mix, other: null } };
    const { input, problems, notes } = checkReading(FUND, reading, TODAY);
    expect(problems).toEqual([]);
    expect(input).toMatchObject({
      mix: FUND.mix,
      offshore: FUND.offshore,
      annualCost: 1.42,
      returns: READING.returns,
    });
    expect(notes).toEqual([
      'The asset classes on the fact sheet were read as 92%, not 100%, so the asset mix was not changed.',
    ]);
  });

  it('keeps the library’s cost when performance fees are being paid back', () => {
    const { input, problems, notes } = checkReading(FUND, { ...READING, annualCost: -0.4 }, TODAY);
    expect(problems).toEqual([]);
    expect(input).toMatchObject({ annualCost: 1.4, mix: READING.mix });
    expect(notes).toEqual([
      'The fact sheet gives an annual cost of -0.4%, outside 0% to 10%, so the cost was not changed.',
    ]);
  });

  it('keeps the library’s asset mix when a class is under 0%, as borrowed cash is', () => {
    const mix = { equity: 101.3, bonds: null, property: null, cash: -1.3, other: null };
    const { input, problems, notes } = checkReading(FUND, { ...READING, mix }, TODAY);
    expect(problems).toEqual([]);
    expect(input).toMatchObject({ mix: FUND.mix, annualCost: 1.42 });
    expect(notes).toEqual([
      'The fact sheet gives 101.3% for equity, so the asset mix was not changed.',
    ]);
  });
});

describe('namesAgree', () => {
  it.each([
    ['Allan Gray Balanced Fund', 'Allan Gray Balanced Fund (Class A)', true],
    ['Satrix Top 40', 'Satrix Top 40 Index Fund', true],
    ['Ninety One Opportunity Fund', 'NINETY ONE OPPORTUNITY', true],
    ['Coronation Balanced Plus', 'Coronation Balanced Defensive', false],
    ['Allan Gray Equity', 'Allan Gray Balanced', false],
    // A word one name has and the other lacks tells the funds apart.
    ['Example Balanced Fund', 'Example Balanced Defensive Fund', false],
    ['Coronation Balanced', 'Coronation Balanced Plus Fund', false],
    // Registration and class markers do not.
    ['Allan Gray Balanced Fund', 'Allan Gray Balanced Fund (RF) Class A1', true],
    ['Satrix Top 40 Index Fund', 'SATRIX TOP 40 INDEX FUND (RF)', true],
  ])('%s and %s agree: %s', (ours, theirs, agree) => {
    expect(namesAgree(ours, theirs)).toBe(agree);
  });

  it.each([
    ['Coronation Global Capital Plus Fund', 'Coronation Global Capital Plus Fund USD Hedged', true],
    ['Orbis SICAV Japan Equity Fund', 'Orbis SICAV Japan Equity (Yen) Fund', true],
    ['Coronation Balanced', 'Coronation Balanced Defensive Fund', false],
  ])('with the same ISIN, %s and %s agree: %s', (ours, theirs, agree) => {
    expect(namesAgree(ours, theirs, true)).toBe(agree);
  });

  it('passes over the currency in a sheet’s name only when the ISINs match', () => {
    const fund = { ...FUND, isin: 'ZAE000001012' };
    const fundName = `${FUND.name} USD Hedged`;
    const same = checkReading(fund, { ...READING, fundName, isin: fund.isin }, TODAY);
    expect(same.problems).toEqual([]);
    const unknown = checkReading(fund, { ...READING, fundName, isin: null }, TODAY);
    expect(unknown.problems).toEqual([`The fact sheet is for “${fundName}”, not this fund.`]);
  });
});

describe('unattendedProblems — what holds a reading for an admin instead of saving it', () => {
  // A fund whose fact sheet gives no 10-year return, like READING.
  const fund: Fund = { ...FUND, returns: { ...FUND.returns, y10: null } };
  const input = checkReading(fund, READING, TODAY).input!;

  it('lets an ordinary month through', () => {
    expect(unattendedProblems(fund, input)).toEqual([]);
  });

  it('holds a reading that drops a figure the library has', () => {
    expect(
      unattendedProblems(fund, {
        ...input,
        annualCost: null,
        mix: { ...input.mix, property: null },
        returns: { ...input.returns, y5: null },
      }),
    ).toEqual([
      'The fact sheet gave no property figure; the library has 3%.',
      'The fact sheet gave no annual cost; the library has 1.4%.',
      'The fact sheet gave no 5 years return; the library has 9%.',
    ]);
  });

  it('does not count a figure the library never had', () => {
    expect(unattendedProblems({ ...fund, offshore: null }, { ...input, offshore: null })).toEqual(
      [],
    );
  });

  it('holds a reading whose cost or asset mix jumps', () => {
    expect(
      unattendedProblems(fund, {
        ...input,
        annualCost: 2.1,
        mix: { equity: 30, bonds: 50, property: 3, cash: 9, other: 8 },
      }),
    ).toEqual([
      'Equity moved from 60% to 30%.',
      'Bonds moved from 20% to 50%.',
      'The annual cost moved from 1.4% to 2.1%.',
    ]);
  });
});
