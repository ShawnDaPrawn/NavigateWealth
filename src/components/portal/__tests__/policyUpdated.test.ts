import { describe, it, expect } from 'vitest';
import { policyUpdatedDate, policyUpdatedLabel } from '../policyUpdated';

describe('policyUpdated', () => {
  it('writes the date the house way', () => {
    expect(policyUpdatedDate('2026-12-05T10:00:00')).toBe('05 Dec 2026');
    expect(policyUpdatedLabel('2026-12-05T10:00:00')).toBe('Updated 05 Dec 2026');
  });

  it('shows nothing rather than a wrong date', () => {
    for (const value of [undefined, null, '', 'not a date', 42]) {
      expect(policyUpdatedDate(value)).toBe('');
      expect(policyUpdatedLabel(value)).toBe('');
    }
  });
});
