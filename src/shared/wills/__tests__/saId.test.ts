/** Reading a South African identity number. */
import { describe, expect, it } from 'vitest';
import { birthDateFromSaId, readSaId, saIdMatchesBirthDate } from '../saId';

describe('readSaId', () => {
  it('accepts a number with a real date and a correct check digit', () => {
    expect(readSaId('8001015009087')).toEqual({ valid: true, birthDigits: '800101' });
    expect(readSaId('800101 5009 087').valid).toBe(true);
  });

  it('refuses a wrong check digit, a wrong length and anything but digits', () => {
    expect(readSaId('8001015009088').valid).toBe(false);
    expect(readSaId('800101500908').valid).toBe(false);
    expect(readSaId('80010150090A7').valid).toBe(false);
  });

  it('refuses a date that does not exist', () => {
    // Month 13: the check digit is irrelevant once the date fails.
    expect(readSaId('8013015009087').valid).toBe(false);
    expect(readSaId('8002305009087').valid).toBe(false);
  });

  it('accepts 29 February where either century has it', () => {
    // 1900 was not a leap year, 2000 was.
    expect(readSaId('0002295123083').valid).toBe(true);
  });
});

describe('saIdMatchesBirthDate', () => {
  it('compares the first six digits with the date of birth', () => {
    expect(saIdMatchesBirthDate('8001015009087', '1980-01-01')).toBe(true);
    expect(saIdMatchesBirthDate('8001015009087', '1980-01-02')).toBe(false);
    expect(saIdMatchesBirthDate('not a number', '1980-01-01')).toBe(false);
  });
});

describe('birthDateFromSaId', () => {
  it('reads a year that has not happened yet as the previous century', () => {
    expect(birthDateFromSaId('8001015009087', '2026-12-11')).toBe('1980-01-01');
    expect(birthDateFromSaId('3005055123083', '2026-12-11')).toBe('1930-05-05');
  });

  it('reads a year that has happened as this century', () => {
    expect(birthDateFromSaId('1503205123088', '2026-12-11')).toBe('2015-03-20');
  });

  it('returns nothing for an invalid number', () => {
    expect(birthDateFromSaId('1234', '2026-12-11')).toBeNull();
  });
});
