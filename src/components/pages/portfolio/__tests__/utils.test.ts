import { describe, expect, it } from 'vitest';
import { formatDate } from '../utils';

describe('formatDate', () => {
  it('renders a readable date', () => {
    const s = formatDate('2024-01-15');
    expect(s).toContain('2024');
    expect(s).toContain('Jan');
  });
  it('returns "Not set" for missing values', () => {
    expect(formatDate(null)).toBe('Not set');
    expect(formatDate(undefined)).toBe('Not set');
    expect(formatDate('')).toBe('Not set');
  });
});
