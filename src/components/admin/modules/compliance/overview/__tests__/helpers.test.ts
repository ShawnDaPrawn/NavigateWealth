import { describe, expect, it } from 'vitest';
import { groupObligations, isOverdue, suggestNextDue } from '../obligations';
import { cleanFiles, parseChecks, periodLabel, sample } from '../fileReviews';
import { obligationFixture } from '../../registers/__tests__/harness';

describe('suggestNextDue', () => {
  it.each([
    ['Every 12 months', '2026-11-29', '2027-11-29'],
    ['Every month', '2026-01-31', '2026-02-28'],
    ['every 3 months', '2026-11-29', '2027-02-28'],
    ['Every 2 years', '2026-11-29', '2028-11-29'],
    ['Every 2 weeks', '2026-11-29', '2026-12-13'],
    ['Every 10 days', '2026-11-29', '2026-12-09'],
    ['Every quarter', '2026-11-29', '2027-02-28'],
    ['Annually', '2026-11-29', '2027-11-29'],
    ['Twice a year', '2026-01-15', '2026-07-15'],
    ['By 31 May each year', '2026-11-29', '2027-05-31'],
    ['By 31 May each year', '2026-03-01', '2026-05-31'],
  ])('%s from %s is %s', (frequency, from, expected) => {
    expect(suggestNextDue(frequency, from)).toBe(expected);
  });

  it.each(['When details change', 'On invoice', '6 months after year end', '', 'Every 0 months'])(
    'has no suggestion for "%s"',
    (frequency) => {
      expect(suggestNextDue(frequency, '2026-11-29')).toBe('');
    },
  );

  it('needs a real date to count from', () => {
    expect(suggestNextDue('Every month', '')).toBe('');
    expect(suggestNextDue('By 45 May each year', '2026-01-01')).toBe('');
    expect(suggestNextDue('By 3 Xyz each year', '2026-01-01')).toBe('');
  });
});

describe('obligations', () => {
  it('groups by regulator in a fixed order, soonest first, undated last', () => {
    const groups = groupObligations([
      obligationFixture({ id: '1', regulator: 'FSCA', name: 'B', nextDue: '' }),
      obligationFixture({ id: '2', regulator: 'FSCA', name: 'A', nextDue: '2027-01-01' }),
      obligationFixture({ id: '3', regulator: 'FIC', name: 'C', nextDue: '2026-12-01' }),
      obligationFixture({ id: '4', regulator: 'Other', name: 'D' }),
    ]);
    expect(groups.map((g) => g.regulator)).toEqual(['FIC', 'FSCA', 'Other']);
    expect(groups[1].rows.map((o) => o.id)).toEqual(['2', '1']);
  });

  it('is overdue only when a date has passed', () => {
    expect(isOverdue(obligationFixture({ nextDue: '2026-11-28' }), '2026-11-29')).toBe(true);
    expect(isOverdue(obligationFixture({ nextDue: '2026-11-29' }), '2026-11-29')).toBe(false);
    expect(isOverdue(obligationFixture({ nextDue: '' }), '2026-11-29')).toBe(false);
  });
});

describe('file review helpers', () => {
  it('names the period after the month', () => {
    expect(periodLabel('2026-11-29')).toBe('Nov 2026');
    expect(periodLabel('nope')).toBe('');
  });

  it('reads a checklist one check per line, dropping blanks and repeats', () => {
    expect(parseChecks(' Needs analysis \n\nneeds analysis\nRecord of advice  ')).toEqual([
      'Needs analysis',
      'Record of advice',
    ]);
  });

  it('counts clean files', () => {
    expect(
      cleanFiles({
        files: [
          { client: 'a', failed: [], note: '' },
          { client: 'b', failed: [1], note: '' },
        ],
      }),
    ).toBe(1);
  });

  it('samples without repeats and never more than there are', () => {
    const picked = sample([1, 2, 3, 4, 5], 3, () => 0.5);
    expect(new Set(picked).size).toBe(3);
    expect(sample([1, 2], 5)).toHaveLength(2);
    expect(sample([1, 2], -1)).toEqual([]);
  });
});
