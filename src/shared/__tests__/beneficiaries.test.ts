import { describe, it, expect } from 'vitest';
import {
  formatBeneficiaryText,
  formatShare,
  hasBeneficiaries,
  beneficiaryCellValue,
  isBeneficiaryList,
  parseBeneficiaries,
  totalShare,
} from '../beneficiaries';

const rows = [
  { name: 'Thandi Mokoena', relationship: 'Spouse', share: 60 },
  { name: 'Sipho Mokoena', relationship: 'Son', share: 40 },
];

describe('parseBeneficiaries', () => {
  it('reads the rows the form saves, and drops rows left blank', () => {
    expect(parseBeneficiaries([...rows, { name: ' ', relationship: '', share: null }])).toEqual({
      rows,
      text: '',
    });
  });

  it('reads a share given as text, and a missing share as null', () => {
    expect(
      parseBeneficiaries([
        { name: 'A', relationship: '', share: '50%' },
        { name: 'B', relationship: 'Daughter' },
      ]).rows,
    ).toEqual([
      { name: 'A', relationship: '', share: 50 },
      { name: 'B', relationship: 'Daughter', share: null },
    ]);
  });

  it('reads the JSON a spreadsheet hands back', () => {
    expect(parseBeneficiaries(JSON.stringify(rows))).toEqual({ rows, text: '' });
  });

  it('reads "Name, relationship, share" lines, split by semicolons or new lines', () => {
    expect(parseBeneficiaries('Thandi Mokoena, Spouse, 60%; Sipho Mokoena, Son, 40%')).toEqual({
      rows,
      text: '',
    });
    expect(
      parseBeneficiaries('Thandi Mokoena, Spouse, 60%\nSipho Mokoena, Son, 40 %').rows,
    ).toEqual(rows);
    expect(parseBeneficiaries('Estate late, 100%').rows).toEqual([
      { name: 'Estate late', relationship: '', share: 100 },
    ]);
  });

  it('keeps text it cannot read as rows exactly as written, and never guesses', () => {
    expect(parseBeneficiaries('Spouse 100%')).toEqual({ rows: [], text: 'Spouse 100%' });
    expect(parseBeneficiaries('Thandi, Spouse, 60%\nthe children equally')).toEqual({
      rows: [],
      text: 'Thandi, Spouse, 60%\nthe children equally',
    });
    expect(parseBeneficiaries('[not json')).toEqual({ rows: [], text: '[not json' });
  });

  it('reads nothing from empty values', () => {
    for (const value of [null, undefined, '', '   ', []]) {
      expect(parseBeneficiaries(value)).toEqual({ rows: [], text: '' });
      expect(hasBeneficiaries(value)).toBe(false);
    }
  });
});

describe('formatBeneficiaryText', () => {
  it('writes one line that reads back as the same rows', () => {
    const text = formatBeneficiaryText(rows);
    expect(text).toBe('Thandi Mokoena, Spouse, 60%; Sipho Mokoena, Son, 40%');
    expect(parseBeneficiaries(text).rows).toEqual(rows);
  });

  it('leaves out what a row does not give, and passes text through', () => {
    expect(formatBeneficiaryText([{ name: 'Jane', relationship: '', share: null }])).toBe('Jane');
    expect(formatBeneficiaryText('As per will')).toBe('As per will');
  });
});

describe('shares', () => {
  it('adds the shares up, ignoring rows without one', () => {
    expect(totalShare(rows)).toBe(100);
    expect(totalShare([{ name: 'A', relationship: '', share: 33.33 }, ...rows])).toBe(133.33);
    expect(totalShare([{ name: 'A', relationship: '', share: null }])).toBeNull();
  });

  it('formats a share plainly', () => {
    expect(formatShare(50)).toBe('50%');
    expect(formatShare(33.333)).toBe('33.33%');
    expect(formatShare(null)).toBe('');
  });
});

describe('isBeneficiaryList', () => {
  it('knows the saved shape from other lists', () => {
    expect(isBeneficiaryList(rows)).toBe(true);
    expect(isBeneficiaryList([])).toBe(true);
    expect(isBeneficiaryList(['a', 'b'])).toBe(false);
    expect(isBeneficiaryList([{ fund: 'X' }])).toBe(false);
    expect(isBeneficiaryList('Thandi, Spouse, 100%')).toBe(false);
  });
});

describe('beneficiaryCellValue', () => {
  it('writes readable text only when it reads back as the same rows', () => {
    expect(beneficiaryCellValue(rows)).toBe('Thandi Mokoena, Spouse, 60%; Sipho Mokoena, Son, 40%');
    const comma = [{ name: 'Mokoena, Thandi', relationship: 'Spouse', share: 100 }];
    expect(beneficiaryCellValue(comma)).toBe(JSON.stringify(comma));
    expect(parseBeneficiaries(beneficiaryCellValue(comma)).rows).toEqual(comma);
    expect(beneficiaryCellValue('As per will')).toBe('As per will');
    expect(beneficiaryCellValue([])).toBe('');
  });
});
