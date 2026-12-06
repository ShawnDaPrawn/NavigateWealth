/**
 * What the activity card draws from an issue's insights.
 */
import { describe, expect, it } from 'vitest';
import { emptyIssueInsights, type IssueInsights } from '@/shared/quality/issueInsights';
import { activityBars, breakdownGroups, shortRelease } from '../issueActivity';

function insightsWith(overrides: Partial<IssueInsights>): IssueInsights {
  return { ...emptyIssueInsights(), ...overrides };
}

const ninetyDays = Array.from({ length: 90 }, (_, index) => {
  const day = new Date(Date.UTC(2026, 8, 8 + index));
  return { t: day.toISOString().slice(0, 10), n: index };
});

describe('activityBars', () => {
  it('draws the last fourteen days, or all ninety', () => {
    const insights = insightsWith({ daily: ninetyDays });

    const fortnight = activityBars(insights, '14d');
    expect(fortnight).toHaveLength(14);
    expect(fortnight.at(-1)).toMatchObject({ key: '2026-12-06', n: 89 });
    expect(fortnight[0].key).toBe('2026-11-23');

    expect(activityBars(insights, '90d')).toHaveLength(90);
  });

  it('names a day as that day, whatever the clock of the reader', () => {
    const [bar] = activityBars(insightsWith({ daily: [{ t: '2026-12-06', n: 1 }] }), '14d');
    expect(bar.label).toMatch(/^0?6 Dec$/);
    expect(bar.title).toMatch(/^0?6 Dec 2026$/);
  });

  it('draws the last day by the hour', () => {
    const bars = activityBars(
      insightsWith({
        hourly: [
          { t: '2026-12-06T09:00:00+00:00', n: 0 },
          { t: '2026-12-06T10:00:00+00:00', n: 4 },
        ],
      }),
      '24h',
    );
    expect(bars.map((bar) => bar.n)).toEqual([0, 4]);
    expect(bars[1].label).toMatch(/^\d{2}:00$/);
    expect(bars[1].title).toContain('2026');
  });

  it('leaves out a bucket it cannot date', () => {
    expect(activityBars(insightsWith({ hourly: [{ t: 'soon', n: 2 }] }), '24h')).toEqual([]);
    expect(activityBars(insightsWith({ daily: [{ t: 'someday', n: 2 }] }), '90d')).toEqual([]);
  });
});

describe('breakdownGroups', () => {
  const insights = insightsWith({
    breakdowns: {
      browser: [
        { value: 'Chrome', n: 8 },
        { value: 'Safari', n: 2 },
        { value: '', n: 1 },
      ],
      release: [{ value: '99003363aa11bb22cc33dd44ee55ff6677889900', n: 3 }],
      device: [{ value: '', n: 11 }],
    },
  });

  it('keeps the order asked for and scales each bar to its group', () => {
    const groups = breakdownGroups(insights, ['release', 'browser']);
    expect(groups.map((group) => group.label)).toEqual(['Release', 'Browser']);
    const browser = groups[1].rows;
    expect(browser.map((row) => row.width)).toEqual([100, 25, 13]);
    expect(browser[2]).toMatchObject({ label: 'Not recorded', unknown: true });
  });

  it('shortens a commit id and keeps the whole of it for the tooltip', () => {
    const [release] = breakdownGroups(insights, ['release']);
    expect(release.rows[0]).toMatchObject({
      label: '9900336',
      full: '99003363aa11bb22cc33dd44ee55ff6677889900',
    });
  });

  it('leaves out a group that only says "not recorded", or has nothing', () => {
    expect(breakdownGroups(insights, ['device', 'os', 'route'])).toEqual([]);
  });
});

describe('shortRelease', () => {
  it('shortens a commit id and nothing else', () => {
    expect(shortRelease('99003363aa11bb22cc33dd44ee55ff6677889900')).toBe('9900336');
    expect(shortRelease('v2026.12.1')).toBe('v2026.12.1');
    expect(shortRelease('')).toBe('');
  });
});
