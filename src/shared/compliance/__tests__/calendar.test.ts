import { describe, expect, it } from 'vitest';
import { saDate, saDayPlus, saToday } from '../calendar';

// South Africa is UTC+2 all year: the South African date turns at 22:00 UTC.
describe('saToday', () => {
  it('is the UTC date until 22:00 UTC', () => {
    expect(saToday(new Date('2026-12-17T00:00:00Z'))).toBe('2026-12-17');
    expect(saToday(new Date('2026-12-17T21:59:59Z'))).toBe('2026-12-17');
  });

  it('is the next day from 22:00 UTC, midnight in Johannesburg', () => {
    expect(saToday(new Date('2026-12-17T22:00:00Z'))).toBe('2026-12-18');
    // When the nightly compliance job runs.
    expect(saToday(new Date('2026-12-17T23:30:00Z'))).toBe('2026-12-18');
  });

  it('turns the month and the year with it', () => {
    expect(saToday(new Date('2026-11-30T22:30:00Z'))).toBe('2026-12-01');
    expect(saToday(new Date('2026-12-31T22:30:00Z'))).toBe('2027-01-01');
  });
});

describe('saDate', () => {
  it('gives a moment its South African day, and leaves a day alone', () => {
    expect(saDate('2026-12-17T21:59:59.000Z')).toBe('2026-12-17');
    expect(saDate('2026-12-17T22:30:00.000Z')).toBe('2026-12-18');
    expect(saDate('2026-12-17')).toBe('2026-12-17');
    expect(saDate('')).toBe('');
    expect(saDate('2026-12-17, as given')).toBe('2026-12-17');
  });
});

describe('saDayPlus', () => {
  it('counts calendar days from the South African date', () => {
    const night = new Date('2026-12-17T23:30:00Z');
    expect(saDayPlus(0, night)).toBe('2026-12-18');
    expect(saDayPlus(1, night)).toBe('2026-12-19');
    expect(saDayPlus(-1, night)).toBe('2026-12-17');
    expect(saDayPlus(30, night)).toBe('2027-01-17');
  });

  it('crosses a leap day', () => {
    expect(saDayPlus(1, new Date('2028-02-28T10:00:00Z'))).toBe('2028-02-29');
    expect(saDayPlus(1, new Date('2028-02-28T22:30:00Z'))).toBe('2028-03-01');
  });
});
