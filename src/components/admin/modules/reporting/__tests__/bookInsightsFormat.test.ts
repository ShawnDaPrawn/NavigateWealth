import { describe, expect, it } from 'vitest';
import { formatDay, formatRand, formatRandCompact, shareOf } from '../bookInsightsFormat';

describe('formatRand', () => {
  it('writes whole rands with spaced thousands', () => {
    expect(formatRand(1250000)).toBe('R 1 250 000');
    expect(formatRand(999.6)).toBe('R 1 000');
    expect(formatRand(0)).toBe('R 0');
  });

  it('keeps the sign and survives a value that is not a number', () => {
    expect(formatRand(-4500)).toBe('-R 4 500');
    expect(formatRand(Number.NaN)).toBe('R 0');
  });
});

describe('formatRandCompact', () => {
  it('shortens to three significant figures', () => {
    expect(formatRandCompact(1_250_000_000)).toBe('R 1.25 bn');
    expect(formatRandCompact(12_400_000)).toBe('R 12.4 m');
    expect(formatRandCompact(950_000)).toBe('R 950 k');
    expect(formatRandCompact(2_000_000)).toBe('R 2 m');
  });

  it('leaves small amounts whole, and keeps the sign', () => {
    expect(formatRandCompact(640.4)).toBe('R 640');
    expect(formatRandCompact(-3_500_000)).toBe('-R 3.5 m');
    expect(formatRandCompact(Number.POSITIVE_INFINITY)).toBe('R 0');
  });
});

describe('shareOf', () => {
  it('gives a rounded percentage of the whole', () => {
    expect(shareOf(34, 100)).toBe('34%');
    expect(shareOf(1, 3)).toBe('33%');
    expect(shareOf(0, 50)).toBe('0%');
  });

  it('does not round a real sliver down to nothing', () => {
    expect(shareOf(1, 1000)).toBe('<1%');
  });

  it('says there is no share when there is no whole', () => {
    expect(shareOf(5, 0)).toBe('—');
  });
});

describe('formatDay', () => {
  it('reads a calendar date without a time zone moving the day', () => {
    expect(formatDay('2026-12-05')).toMatch(/^0?5 Dec$/);
    expect(formatDay('2026-01-01')).toMatch(/^0?1 Jan$/);
  });

  it('hands back what it cannot read', () => {
    expect(formatDay('yesterday')).toBe('yesterday');
  });
});
