/**
 * Merging issues: what a merge writes, and how the list folds merged issues
 * into the one they were merged into.
 *
 * WHAT MATTERS HERE
 * 1. Pointers never chain: merging into a merged issue goes to its primary,
 *    and what was merged into the issue being merged moves with it.
 * 2. Folding adds the counts up and loses no sighting, release or person.
 * 3. A merged issue is always shown under the fingerprint it was merged into,
 *    which is where the database counts its events, even when the issue it
 *    was merged into has left the list.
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

  it('keeps a merged issue under the issue it was merged into when that one has left the list', () => {
    // The database counts a's events under 'aged-out' whether or not that
    // issue is still stored. The list has to name the row the same way, or
    // the row loses its activity and every search match.
    const folded = foldMergedIssues(
      [
        issue('b', { lastSeenAt: '2026-12-01T00:00:00.000Z' }),
        issue('a', {
          title: 'Safari wording',
          occurrences: 6,
          lastSeenAt: '2026-12-05T00:00:00.000Z',
        }),
      ],
      { a: 'aged-out' },
    );

    expect(folded.map((item) => item.fingerprint)).toEqual(['aged-out', 'b']);
    expect(folded[0]).toMatchObject({
      fingerprint: 'aged-out',
      title: 'Safari wording',
      message: 'Message of a',
      occurrences: 6,
      lastSeenAt: '2026-12-05T00:00:00.000Z',
    });
    // Still listed as merged, so it can be unmerged.
    expect(folded[0].mergedIssues).toEqual([
      expect.objectContaining({ fingerprint: 'a', title: 'Safari wording', occurrences: 6 }),
    ]);
  });

  it('shows one row for several merged issues whose primary has left the list', () => {
    const [row, ...rest] = foldMergedIssues(
      [
        issue('a', {
          occurrences: 2,
          firstSeenAt: '2026-11-20T00:00:00.000Z',
          lastSeenAt: '2026-12-03T00:00:00.000Z',
        }),
        issue('c', {
          title: 'Newest wording',
          occurrences: 5,
          lastSeenAt: '2026-12-06T00:00:00.000Z',
        }),
      ],
      { a: 'aged-out', c: 'aged-out' },
    );

    expect(rest).toEqual([]);
    // The face of the one seen most recently; every sighting counted once.
    expect(row).toMatchObject({
      fingerprint: 'aged-out',
      title: 'Newest wording',
      occurrences: 7,
      firstSeenAt: '2026-11-20T00:00:00.000Z',
      lastSeenAt: '2026-12-06T00:00:00.000Z',
    });
    expect((row.mergedIssues ?? []).map((part) => part.fingerprint)).toEqual(['c', 'a']);
  });

  it('counts a person once across merged issues whose primary has left the list', () => {
    const [row] = foldMergedIssues(
      [
        issue('a', { affectedUsers: 2, affectedUserIds: ['u1', 'u2'] }),
        issue('c', { affectedUsers: 2, affectedUserIds: ['u2', 'u3'] }),
      ],
      { a: 'aged-out', c: 'aged-out' },
    );
    expect(row.affectedUsers).toBe(3);
  });

  it('groups one level, exactly as the database does, should a chain ever be stored', () => {
    // a → p and p → root. The database counts a's events under p and p's
    // under root, so the list shows the same two rows: root holding p, and a
    // under p's name.
    const folded = foldMergedIssues([issue('root'), issue('p'), issue('a')], {
      a: 'p',
      p: 'root',
    });
    expect(folded.map((item) => item.fingerprint).sort()).toEqual(['p', 'root']);
    const byFingerprint = Object.fromEntries(folded.map((item) => [item.fingerprint, item]));
    expect(byFingerprint.root.mergedIssues?.map((part) => part.fingerprint)).toEqual(['p']);
    expect(byFingerprint.p.mergedIssues?.map((part) => part.fingerprint)).toEqual(['a']);
    expect(byFingerprint.p.title).toBe('Title of a');
  });
});
