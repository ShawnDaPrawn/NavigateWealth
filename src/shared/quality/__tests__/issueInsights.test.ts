/**
 * Reading what the database says about an issue's events.
 *
 * The answer crosses two boundaries (database to Edge Function, Edge Function
 * to browser). Whatever arrives, the screen gets numbers and lists.
 */
import { describe, expect, it } from 'vitest';
import { asIssueInsights, asIssueOverview, emptyIssueInsights } from '../issueInsights';

describe('asIssueOverview', () => {
  it('reads one entry per fingerprint', () => {
    const overview = asIssueOverview({
      'fp-1': {
        events24h: 3,
        events14d: 12,
        users: 2,
        daily: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 3, 3],
        culprit: 'src/a.tsx:42 in save',
      },
    });
    expect(overview['fp-1']).toEqual({
      events24h: 3,
      events14d: 12,
      users: 2,
      daily: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 3, 3],
      culprit: 'src/a.tsx:42 in save',
    });
  });

  it('always gives fourteen days, today last', () => {
    expect(asIssueOverview({ a: { daily: [5] } }).a.daily).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5,
    ]);
    const long = Array.from({ length: 20 }, (_, i) => i);
    expect(asIssueOverview({ a: { daily: long } }).a.daily).toEqual(long.slice(-14));
    expect(asIssueOverview({ a: {} }).a.daily).toHaveLength(14);
  });

  it('turns anything that is not a count into zero', () => {
    const entry = asIssueOverview({
      a: { events24h: '7', events14d: -4, users: 'many', daily: ['2', null, 1.9] },
    }).a;
    expect(entry.events24h).toBe(7);
    expect(entry.events14d).toBe(0);
    expect(entry.users).toBe(0);
    expect(entry.daily.slice(-3)).toEqual([2, 0, 1]);
    expect(entry.culprit).toBeUndefined();
  });

  it('is empty for an answer that is not an object', () => {
    expect(asIssueOverview(null)).toEqual({});
    expect(asIssueOverview([1, 2])).toEqual({});
    expect(asIssueOverview({ a: 'x', b: null })).toEqual({});
  });
});

describe('asIssueInsights', () => {
  it('reads totals, series and breakdowns', () => {
    const insights = asIssueInsights({
      total: 9,
      events24h: 2,
      events14d: 6,
      users: 3,
      signedOutEvents: 1,
      firstEventAt: '2026-12-01T08:00:00+00:00',
      lastEventAt: '2026-12-06T10:00:00+00:00',
      hourly: [{ t: '2026-12-06T10:00:00+00:00', n: 2 }],
      daily: [{ t: '2026-12-06', n: 2 }],
      breakdowns: {
        browser: [
          { value: 'Chrome', n: 8 },
          { value: '', n: 1 },
        ],
        route: [{ value: '/admin', n: 9 }],
      },
    });
    expect(insights.total).toBe(9);
    expect(insights.hourly).toEqual([{ t: '2026-12-06T10:00:00+00:00', n: 2 }]);
    expect(insights.daily).toEqual([{ t: '2026-12-06', n: 2 }]);
    expect(insights.breakdowns.browser).toEqual([
      { value: 'Chrome', n: 8 },
      { value: '', n: 1 },
    ]);
    expect(insights.firstEventAt).toBe('2026-12-01T08:00:00+00:00');
  });

  it('keeps only the breakdowns it knows, and only rows with a count', () => {
    const insights = asIssueInsights({
      breakdowns: {
        browser: [{ value: 'Chrome', n: 0 }, { value: 7, n: 2 }, 'x'],
        country: [{ value: 'ZA', n: 4 }],
        os: 'Windows',
      },
    });
    expect(insights.breakdowns).toEqual({ browser: [{ value: '', n: 2 }] });
  });

  it('is all zeros for an answer that is not an object', () => {
    expect(asIssueInsights(undefined)).toEqual(emptyIssueInsights());
    expect(asIssueInsights('nope')).toEqual(emptyIssueInsights());
    expect(asIssueInsights({ hourly: 'x', daily: [{ n: 2 }] })).toEqual(emptyIssueInsights());
  });
});
