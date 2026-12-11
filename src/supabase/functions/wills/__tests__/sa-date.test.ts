import { describe, expect, it } from 'vitest';

import { southAfricanDate } from '../sa-date';

describe('southAfricanDate', () => {
  it('is already tomorrow in South Africa for the last two hours of a UTC day', () => {
    expect(southAfricanDate(new Date('2026-12-10T21:59:59Z'))).toBe('2026-12-10');
    expect(southAfricanDate(new Date('2026-12-10T22:00:00Z'))).toBe('2026-12-11');
  });

  it('crosses the year with the country, not with UTC', () => {
    expect(southAfricanDate(new Date('2026-12-31T22:30:00Z'))).toBe('2027-01-01');
  });

  it('reads the clock when it is given no time', () => {
    expect(southAfricanDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
