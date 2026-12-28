/**
 * Links that name their month, and which later months' files to look for.
 *
 * Run: npx vitest run src/supabase/functions/funds
 */
import { describe, expect, it } from 'vitest';

import { monthInLink, newerMonthLinks } from '../dated-link';

const NOW = new Date('2027-01-12T02:47:00Z');

describe('newerMonthLinks', () => {
  it('names each later month, newest first, across a year end', () => {
    expect(newerMonthLinks('https://x.co.za/Files/AGBF%20-%202026-11.pdf', NOW)).toEqual([
      'https://x.co.za/Files/AGBF%20-%202027-01.pdf',
      'https://x.co.za/Files/AGBF%20-%202026-12.pdf',
    ]);
  });

  it('does not take the start of a name for the day', () => {
    expect(newerMonthLinks('https://x.co.za/2026-12-27four-fund.pdf', NOW)).toEqual([
      'https://x.co.za/2027-01-27four-fund.pdf',
    ]);
  });

  it('keeps the way the link writes the month', () => {
    expect(newerMonthLinks('https://x.co.za/fund_202612.pdf', NOW)).toEqual([
      'https://x.co.za/fund_202701.pdf',
    ]);
    expect(newerMonthLinks('https://x.co.za/2026_12_fund.pdf', NOW)).toEqual([
      'https://x.co.za/2027_01_fund.pdf',
    ]);
  });

  it('looks for the newest four months of a link that is far behind', () => {
    expect(newerMonthLinks('https://x.co.za/a-2025-01.pdf', NOW)).toEqual([
      'https://x.co.za/a-2027-01.pdf',
      'https://x.co.za/a-2026-12.pdf',
      'https://x.co.za/a-2026-11.pdf',
      'https://x.co.za/a-2026-10.pdf',
    ]);
  });

  it('moves a month in the folder, and every date in the link together', () => {
    expect(newerMonthLinks('https://x.co.za/202612/Balanced%20Fund%20A2.pdf', NOW)).toEqual([
      'https://x.co.za/202701/Balanced%20Fund%20A2.pdf',
    ]);
    expect(newerMonthLinks('https://x.co.za/2026-12/Class%20A%20at%202026-11-30.pdf', NOW)).toEqual(
      ['https://x.co.za/2027-01/Class%20A%20at%202026-12-31.pdf'],
    );
    const march = new Date('2028-03-05T00:00:00Z');
    expect(newerMonthLinks('https://x.co.za/2028-02/at%202028-01-31.pdf', march)).toEqual([
      'https://x.co.za/2028-03/at%202028-02-29.pdf',
    ]);
  });

  it('leaves alone a link that names no month, or names this one', () => {
    for (const url of [
      'https://x.co.za/balanced.pdf',
      'https://x.co.za/a-2027-01.pdf',
      'https://x.co.za/a-120261145.pdf',
      'https://x.co.za/media/2026/balanced.pdf',
    ]) {
      expect(newerMonthLinks(url, NOW)).toEqual([]);
    }
  });
});

describe('monthInLink', () => {
  it('is the end of the newest month the link names', () => {
    const day = (url: string) => monthInLink(url)?.toISOString().slice(0, 10);
    expect(day('https://x.co.za/2026-12/Fund%20at%202026-11-30.pdf')).toBe('2026-12-31');
    expect(day('https://x.co.za/fund.pdf')).toBeUndefined();
  });
});
