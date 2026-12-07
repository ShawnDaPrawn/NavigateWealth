/**
 * Which issues the merge picker suggests: the ones whose newest event points
 * at the same code.
 */
import { describe, expect, it } from 'vitest';
import type { IssueOverview } from '@/shared/quality/issueInsights';
import { culpritCode, sameCodeIssues } from '../issueMerging';
import type { QualityIssue } from '../types';

let sequence = 0;
function makeIssue(overrides: Partial<QualityIssue> = {}): QualityIssue {
  sequence += 1;
  return {
    id: `issue-${sequence}`,
    fingerprint: `fp-${sequence}`,
    source: 'runtime-client',
    category: 'runtime',
    priority: 'medium',
    severity: 'error',
    status: 'open',
    title: `Issue ${sequence}`,
    summary: 'Something failed.',
    message: 'Something failed',
    firstSeenAt: '2026-12-01T08:00:00Z',
    lastSeenAt: '2026-12-06T10:00:00Z',
    occurrences: 1,
    ...overrides,
  };
}

const entry = (culprit?: string) => ({
  events24h: 1,
  events14d: 1,
  users: 0,
  daily: Array.from({ length: 14 }, () => 0),
  culprit,
});

describe('culpritCode', () => {
  it('drops the line when the function is known', () => {
    expect(culpritCode('src/calendar/CalendarModule.tsx:214 in loadEvents')).toBe(
      'src/calendar/CalendarModule.tsx in loadEvents',
    );
  });

  it('keeps the line when there is no function to go by', () => {
    expect(culpritCode('src/calendar/CalendarModule.tsx:214')).toBe(
      'src/calendar/CalendarModule.tsx:214',
    );
  });

  it('answers nothing for a culprit it cannot read', () => {
    expect(culpritCode(undefined)).toBeNull();
    expect(culpritCode('')).toBeNull();
    expect(culpritCode('somewhere in the app')).toBeNull();
  });
});

describe('sameCodeIssues', () => {
  const chrome = makeIssue({ title: 'Chrome wording' });
  const safari = makeIssue({ title: 'Safari wording', lastSeenAt: '2026-12-05T10:00:00Z' });
  const firefox = makeIssue({ title: 'Firefox wording', lastSeenAt: '2026-12-06T12:00:00Z' });
  const elsewhere = makeIssue({ title: 'Another function' });
  const noEvents = makeIssue({ title: 'No events yet' });
  const audit = makeIssue({ title: 'Vulnerable package', source: 'audit', category: 'security' });
  const all = [chrome, safari, firefox, elsewhere, noEvents, audit];
  const overview: IssueOverview = {
    [chrome.fingerprint]: entry('src/calendar/CalendarModule.tsx:214 in loadEvents'),
    // A neighbouring line of the same statement.
    [safari.fingerprint]: entry('src/calendar/CalendarModule.tsx:215 in loadEvents'),
    [firefox.fingerprint]: entry('src/calendar/CalendarModule.tsx:214 in loadEvents'),
    [elsewhere.fingerprint]: entry('src/calendar/CalendarModule.tsx:300 in saveEvent'),
    [audit.fingerprint]: entry('src/calendar/CalendarModule.tsx:214 in loadEvents'),
  };

  it('names the other issues at the same file and function, seen most recently first', () => {
    expect(sameCodeIssues(chrome, all, overview).map((issue) => issue.title)).toEqual([
      'Firefox wording',
      'Safari wording',
    ]);
  });

  it('suggests nothing for an issue with no event to point anywhere', () => {
    expect(sameCodeIssues(noEvents, all, overview)).toEqual([]);
  });

  it('suggests nothing before the activity has loaded', () => {
    expect(sameCodeIssues(chrome, all, undefined)).toEqual([]);
  });

  it('never suggests, or suggests for, a finding that cannot be merged', () => {
    expect(sameCodeIssues(audit, all, overview)).toEqual([]);
    expect(sameCodeIssues(chrome, all, overview)).not.toContain(audit);
  });

  it('leaves out an issue that cannot hold this one, and suggests the next that can', () => {
    const parts = (count: number, label: string) =>
      Array.from({ length: count }, (_, index) => ({
        fingerprint: `${label}-${index}`,
        source: 'runtime-client' as const,
        title: `${label} ${index}`,
        message: 'x',
        occurrences: 1,
        lastSeenAt: '2026-12-01T10:00:00Z',
      }));
    const here = 'src/calendar/CalendarModule.tsx:214 in loadEvents';
    const full = makeIssue({
      title: 'Holds the limit',
      lastSeenAt: '2026-12-07T10:00:00Z',
      mergedIssues: parts(25, 'full'),
    });
    const nearlyFull = makeIssue({
      title: 'Room for one',
      lastSeenAt: '2026-12-06T10:00:00Z',
      mergedIssues: parts(24, 'nearly'),
    });
    const alone = makeIssue({ title: 'On its own', lastSeenAt: '2026-12-02T10:00:00Z' });
    const group = makeIssue({
      title: 'Brings two with it',
      lastSeenAt: '2026-12-03T10:00:00Z',
      mergedIssues: parts(2, 'mine'),
    });
    const issues = [alone, group, full, nearlyFull];
    const pointing: IssueOverview = Object.fromEntries(
      issues.map((issue) => [issue.fingerprint, entry(here)]),
    );

    // The server refuses a merge that would put more than 25 issues into one.
    expect(sameCodeIssues(alone, issues, pointing).map((issue) => issue.title)).toEqual([
      'Room for one',
      'Brings two with it',
    ]);
    // An issue moves with what was merged into it: three do not fit in one place.
    expect(sameCodeIssues(group, issues, pointing).map((issue) => issue.title)).toEqual([
      'On its own',
    ]);
  });

  it('does not match two culprits that are only a file and different lines', () => {
    const a = makeIssue();
    const b = makeIssue();
    expect(
      sameCodeIssues(a, [a, b], {
        [a.fingerprint]: entry('src/a.ts:10'),
        [b.fingerprint]: entry('src/a.ts:90'),
      }),
    ).toEqual([]);
  });
});
