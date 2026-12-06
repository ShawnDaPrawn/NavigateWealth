/**
 * Merging issues: what a merge writes, and how the list folds merged issues
 * into the one they were merged into.
 *
 * WHAT MATTERS HERE
 * 1. Pointers never chain: merging into a merged issue goes to its primary,
 *    and what was merged into the issue being merged moves with it.
 * 2. Folding adds the counts up and loses no sighting, release or person.
 * 3. A pointer to an issue that is not on the list never hides the alias.
 *
 * Run: npx vitest run src/shared/quality/__tests__/issueMerges.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_MERGED_PER_ISSUE,
  aliasesOf,
  asIssueMergeMap,
  canMergeIssue,
  foldMergedIssues,
  planIssueMerge,
  primaryOf,
} from '../issueMerges';
import type { QualityIssue } from '../qualityIssues';

function issue(fingerprint: string, overrides: Partial<QualityIssue> = {}): QualityIssue {
  return {
    id: fingerprint,
    fingerprint,
    source: 'runtime-client',
    severity: 'error',
    category: 'runtime',
    priority: 'high',
    status: 'open',
    title: `Title of ${fingerprint}`,
    message: `Message of ${fingerprint}`,
    firstSeenAt: '2026-12-01T10:00:00.000Z',
    lastSeenAt: '2026-12-02T10:00:00.000Z',
    occurrences: 1,
    ...overrides,
  } as QualityIssue;
}

describe('asIssueMergeMap', () => {
  it('keeps alias → primary pairs and leaves out anything malformed', () => {
    expect(asIssueMergeMap({ a: 'b', c: 7, d: '', e: 'e', '': 'x' })).toEqual({ a: 'b' });
    expect(asIssueMergeMap(null)).toEqual({});
    expect(asIssueMergeMap(['a', 'b'])).toEqual({});
  });
});

describe('aliasesOf and primaryOf', () => {
  const merges = { a: 'p', b: 'p', c: 'q' };

  it('names what is folded into an issue', () => {
    expect(aliasesOf(merges, 'p').sort()).toEqual(['a', 'b']);
    expect(aliasesOf(merges, 'a')).toEqual([]);
  });

  it('names the issue a fingerprint is shown under', () => {
    expect(primaryOf(merges, 'a')).toBe('p');
    expect(primaryOf(merges, 'p')).toBe('p');
    expect(primaryOf(merges, 'unknown')).toBe('unknown');
  });
});

describe('canMergeIssue', () => {
  it('allows errors caught while the app runs and nothing else', () => {
    expect(canMergeIssue({ source: 'runtime-client' })).toBe(true);
    expect(canMergeIssue({ source: 'runtime-server' })).toBe(true);
    expect(canMergeIssue({ source: 'build' })).toBe(false);
    expect(canMergeIssue({ source: 'audit' })).toBe(false);
  });
});

describe('planIssueMerge', () => {
  it('points one issue at another', () => {
    expect(planIssueMerge({}, 'a', 'p')).toEqual({ ok: true, primary: 'p', aliases: ['a'] });
  });

  it('goes to the primary when the target is itself merged', () => {
    expect(planIssueMerge({ p: 'root' }, 'a', 'p')).toEqual({
      ok: true,
      primary: 'root',
      aliases: ['a'],
    });
  });

  it('moves what was merged into the issue along with it', () => {
    const plan = planIssueMerge({ x: 'a', y: 'a' }, 'a', 'p');
    expect(plan.ok && plan.primary).toBe('p');
    expect(plan.ok && [...plan.aliases].sort()).toEqual(['a', 'x', 'y']);
  });

  it('refuses a merge that changes nothing or would point an issue at itself', () => {
    expect(planIssueMerge({}, 'a', 'a')).toEqual({ ok: false, reason: 'same' });
    // Already merged into that issue.
    expect(planIssueMerge({ a: 'p' }, 'a', 'p')).toEqual({ ok: false, reason: 'same' });
    // The target is merged into the issue being merged.
    expect(planIssueMerge({ p: 'a' }, 'a', 'p')).toEqual({ ok: false, reason: 'same' });
    // Two aliases of the same primary.
    expect(planIssueMerge({ a: 'p', b: 'p' }, 'a', 'b')).toEqual({ ok: false, reason: 'same' });
  });

  it('refuses to fold more issues into one than it holds', () => {
    const merges = Object.fromEntries(
      Array.from({ length: MAX_MERGED_PER_ISSUE }, (_, index) => [`alias-${index}`, 'p']),
    );
    expect(planIssueMerge(merges, 'a', 'p')).toEqual({ ok: false, reason: 'full' });
    const { 'alias-0': _dropped, ...oneFewer } = merges;
    expect(planIssueMerge(oneFewer, 'a', 'p').ok).toBe(true);
  });
});

describe('foldMergedIssues', () => {
  it('hands the list back untouched when nothing is merged', () => {
    const issues = [issue('a'), issue('b')];
    expect(foldMergedIssues(issues, {})).toBe(issues);
    expect(foldMergedIssues(issues, { gone: 'also-gone' })).toBe(issues);
  });

  it('folds an alias into its primary: one row, counts added, the widest dates', () => {
    const folded = foldMergedIssues(
      [
        issue('p', {
          occurrences: 4,
          firstSeenAt: '2026-12-02T00:00:00.000Z',
          lastSeenAt: '2026-12-03T00:00:00.000Z',
          status: 'acknowledged',
          ownerName: 'Thandi',
        }),
        issue('a', {
          occurrences: 6,
          firstSeenAt: '2026-11-20T00:00:00.000Z',
          lastSeenAt: '2026-12-05T00:00:00.000Z',
          title: 'Safari wording',
          summary: 'The page could not read a value',
        }),
        issue('other'),
      ],
      { a: 'p' },
    );

    expect(folded.map((item) => item.fingerprint).sort()).toEqual(['other', 'p']);
    const primary = folded.find((item) => item.fingerprint === 'p');
    expect(primary).toMatchObject({
      title: 'Title of p',
      status: 'acknowledged',
      ownerName: 'Thandi',
      occurrences: 10,
      firstSeenAt: '2026-11-20T00:00:00.000Z',
      lastSeenAt: '2026-12-05T00:00:00.000Z',
    });
    expect(primary?.mergedIssues).toEqual([
      {
        fingerprint: 'a',
        source: 'runtime-client',
        title: 'Safari wording',
        message: 'Message of a',
        summary: 'The page could not read a value',
        occurrences: 6,
        lastSeenAt: '2026-12-05T00:00:00.000Z',
      },
    ]);
  });

  it('puts the issue seen most recently first, counting the merged sightings', () => {
    const folded = foldMergedIssues(
      [
        issue('newer', { lastSeenAt: '2026-12-04T00:00:00.000Z' }),
        issue('p', { lastSeenAt: '2026-12-01T00:00:00.000Z' }),
        issue('a', { lastSeenAt: '2026-12-06T00:00:00.000Z' }),
      ],
      { a: 'p' },
    );
    expect(folded.map((item) => item.fingerprint)).toEqual(['p', 'newer']);
  });

  it('counts a person who hit both issues once, when the ids are there to tell', () => {
    const [primary] = foldMergedIssues(
      [
        issue('p', { affectedUsers: 2, affectedUserIds: ['u1', 'u2'] }),
        issue('a', { affectedUsers: 2, affectedUserIds: ['u2', 'u3'] }),
      ],
      { a: 'p' },
    );
    expect(primary.affectedUsers).toBe(3);
    expect([...(primary.affectedUserIds ?? [])].sort()).toEqual(['u1', 'u2', 'u3']);
  });

  it('adds the people up when an issue only has a count', () => {
    const [primary] = foldMergedIssues(
      [
        issue('p', { affectedUsers: 5, affectedUserIds: ['u1', 'u2'] }),
        issue('a', { affectedUsers: 2, affectedUserIds: ['u2', 'u3'] }),
      ],
      { a: 'p' },
    );
    expect(primary.affectedUsers).toBe(7);
  });

  it('is anonymous only when every part is', () => {
    const merges = { a: 'p' };
    const both = foldMergedIssues(
      [issue('p', { anonymous: true }), issue('a', { anonymous: true })],
      merges,
    );
    const one = foldMergedIssues([issue('p', { anonymous: true }), issue('a')], merges);
    expect(both[0].anonymous).toBe(true);
    expect(one[0].anonymous).toBeUndefined();
  });

  it('carries every release either was seen in', () => {
    const [primary] = foldMergedIssues(
      [
        issue('p', {
          releases: [
            {
              release: 'aaa1111',
              firstSeenAt: '2026-12-01T00:00:00.000Z',
              lastSeenAt: '2026-12-02T00:00:00.000Z',
              occurrences: 2,
            },
          ],
        }),
        issue('a', {
          releases: [
            {
              release: 'bbb2222',
              firstSeenAt: '2026-12-03T00:00:00.000Z',
              lastSeenAt: '2026-12-04T00:00:00.000Z',
              occurrences: 1,
            },
          ],
        }),
      ],
      { a: 'p' },
    );
    expect((primary.releases ?? []).map((sighting) => sighting.release).sort()).toEqual([
      'aaa1111',
      'bbb2222',
    ]);
  });

  it('shows an alias as itself when its primary is not on the list', () => {
    const issues = [issue('a'), issue('b')];
    const folded = foldMergedIssues(issues, { a: 'aged-out' });
    expect(folded.map((item) => item.fingerprint)).toEqual(['a', 'b']);
    expect(folded[0].mergedIssues).toBeUndefined();
  });

  it('does not follow a chain, should one ever be stored', () => {
    // a → p and p → root: p is folded into root, and a stays visible rather
    // than vanishing under an issue that is itself hidden.
    const folded = foldMergedIssues([issue('root'), issue('p'), issue('a')], {
      a: 'p',
      p: 'root',
    });
    expect(folded.map((item) => item.fingerprint).sort()).toEqual(['a', 'root']);
  });
});
