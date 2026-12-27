import { describe, expect, it } from 'vitest';
import { formatDate } from '../format';

describe('formatDate', () => {
  it('writes out a day, and the South African day of a moment', () => {
    expect(formatDate('2026-03-12')).toBe('12 Mar 2026');
    // Half past midnight on 13 March in South Africa.
    expect(formatDate('2026-03-12T22:30:00.000Z')).toBe('13 Mar 2026');
    expect(formatDate('')).toBe('–');
    expect(formatDate('soon')).toBe('–');
  });
});
