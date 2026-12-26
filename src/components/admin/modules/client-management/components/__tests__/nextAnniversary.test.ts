import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextAnniversary } from '../clientOverview/format';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 26, 9, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

it('counts an anniversary that falls today, and moves on the day after', () => {
  const today = nextAnniversary('2020-12-26')!;
  expect([today.getFullYear(), today.getMonth(), today.getDate()]).toEqual([2026, 11, 26]);
  expect(nextAnniversary('2020-12-25')!.getFullYear()).toBe(2027);
});

it('never counts the start date itself: the first renewal is a year on', () => {
  expect(nextAnniversary('2026-12-26')!.getFullYear()).toBe(2027);
  expect(nextAnniversary('2027-01-02')!.getFullYear()).toBe(2028);
});
