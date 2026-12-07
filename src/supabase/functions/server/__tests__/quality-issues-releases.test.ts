/**
 * The release register and the rule it feeds: a resolved issue reopens only
 * when it is seen in the release its fix is in, or a later one.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/quality-issues-releases.test.ts
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { kvStore } = await import('./helpers/contract-harness.ts');
const {
  __resetReleaseRegisterForTests,
  loadReleaseRegister,
  newestRelease,
  normalizeRelease,
  registerRelease,
  withFixRelease,
  withRegisteredReleases,
} = await import('../quality-issues-releases.ts');
const { combineSnapshots } = await import('../quality-issues-state.ts');
const { mergeWorkflowState, reopenRecurringWorkflows } =
  await import('../quality-issues-automation.ts');
const { createEmptyQualityIssueSnapshot } =
  await import('../../../../shared/quality/qualityIssues.ts');
type QualityIssue = import('../../../../shared/quality/qualityIssues.ts').QualityIssue;
type Workflow = import('../../../../shared/quality/qualityIssues.ts').QualityIssueWorkflowState;

const OLD = 'aaaaaaa1';
const FIX = 'bbbbbbb2';
const NEXT = 'ccccccc3';

const REGISTER = {
  [OLD]: '2026-12-01T08:00:00.000Z',
  [FIX]: '2026-12-03T08:00:00.000Z',
  [NEXT]: '2026-12-05T08:00:00.000Z',
};

const issue = (releases: Array<[release: string, lastSeenAt: string]>): QualityIssue => ({
  id: 'i-1',
  source: 'runtime-client',
  category: 'runtime',
  priority: 'high',
  fingerprint: 'fp-1',
  severity: 'error',
  status: 'open',
  title: 'Crash',
  message: 'Crash',
  firstSeenAt: '2026-11-30T00:00:00.000Z',
  lastSeenAt:
    releases
      .map(([, at]) => at)
      .sort()
      .pop() ?? '2026-11-30T00:00:00.000Z',
  occurrences: releases.length || 1,
  releases: releases.map(([release, lastSeenAt]) => ({
    release,
    firstSeenAt: lastSeenAt,
    lastSeenAt,
    occurrences: 1,
  })),
});

const resolved = (overrides: Partial<Workflow> = {}): Workflow => ({
  fingerprint: 'fp-1',
  status: 'resolved',
  resolvedAt: '2026-12-03T09:00:00.000Z',
  ...overrides,
});

const statusOf = (theIssue: QualityIssue, workflow: Workflow, register = REGISTER) =>
  combineSnapshots(
    createEmptyQualityIssueSnapshot(),
    [theIssue],
    [],
    { 'fp-1': workflow },
    register,
  ).issues[0].status;

beforeEach(() => {
  kvStore.clear();
  __resetReleaseRegisterForTests();
});

describe('normalizeRelease', () => {
  it('accepts a commit id and nothing else', () => {
    expect(normalizeRelease('8F78319C9f13')).toBe('8f78319c9f13');
    expect(normalizeRelease('local')).toBe('');
    expect(normalizeRelease('abc')).toBe('');
    expect(normalizeRelease(undefined)).toBe('');
    expect(normalizeRelease('8f78319c; drop table')).toBe('');
  });
});

describe('the register', () => {
  it('keeps the first commit time a release was registered with', async () => {
    await registerRelease(OLD, '2026-12-01T08:00:00.000Z');
    await registerRelease(OLD, '2026-12-02T08:00:00.000Z');
    __resetReleaseRegisterForTests();
    await registerRelease(OLD, '2026-12-03T08:00:00.000Z');

    expect(await loadReleaseRegister()).toEqual({ [OLD]: '2026-12-01T08:00:00.000Z' });
  });

  it('never lets a late report from an old build look like the newest release', async () => {
    // The fix shipped on the 3rd. A tab still on the build from the 1st is the
    // first thing to report after that.
    await registerRelease(FIX, REGISTER[FIX], Date.parse('2026-12-03T08:05:00.000Z'));
    await registerRelease(OLD, REGISTER[OLD], Date.parse('2026-12-09T08:00:00.000Z'));

    const register = await loadReleaseRegister();
    expect(register[OLD]).toBe(REGISTER[OLD]);
    expect(newestRelease(register)?.release).toBe(FIX);
  });

  it('files a release now when its commit time is missing, malformed or in the future', async () => {
    const now = Date.parse('2026-12-06T12:00:00.000Z');
    await registerRelease('1111111a', undefined, now);
    await registerRelease('2222222b', 'last tuesday', now);
    await registerRelease('3333333c', '2031-01-01T00:00:00.000Z', now);
    await registerRelease('4444444d', '2026-12-06T12:03:00.000Z', now); // clock skew

    expect(await loadReleaseRegister()).toEqual({
      '1111111a': '2026-12-06T12:00:00.000Z',
      '2222222b': '2026-12-06T12:00:00.000Z',
      '3333333c': '2026-12-06T12:00:00.000Z',
      '4444444d': '2026-12-06T12:03:00.000Z',
    });
  });

  it('keeps the sixty newest, and does not let an older release back in', async () => {
    const day = (n: number) => new Date(Date.UTC(2026, 0, n, 8)).toISOString();
    const name = (n: number) => `${String(n).padStart(4, '0')}abcd`;
    const now = Date.parse('2026-12-06T12:00:00.000Z');
    for (let n = 1; n <= 61; n += 1) await registerRelease(name(n), day(n), now);

    let register = await loadReleaseRegister();
    expect(Object.keys(register)).toHaveLength(60);
    expect(register[name(1)]).toBeUndefined();

    // A fresh isolate, and a tab still on the first build reports again.
    __resetReleaseRegisterForTests();
    await registerRelease(name(1), day(1), now);

    register = await loadReleaseRegister();
    expect(register[name(1)]).toBeUndefined();
    expect(Object.keys(register)).toHaveLength(60);
    expect(newestRelease(register)?.release).toBe(name(61));
  });

  it('names the newest release', async () => {
    expect(newestRelease(REGISTER)).toEqual({ release: NEXT, registeredAt: REGISTER[NEXT] });
    expect(newestRelease({})).toBeUndefined();
  });

  it('ignores a stored value that is not a register', async () => {
    kvStore.set('quality_issues:releases', ['not', 'a', 'map']);
    expect(await loadReleaseRegister()).toEqual({});
    kvStore.set('quality_issues:releases', { [OLD]: 'yesterday', nope: REGISTER[OLD] });
    expect(await loadReleaseRegister()).toEqual({});
  });

  it('never throws when the store does', async () => {
    const kv = await import('../kv_store.tsx');
    vi.mocked(kv.get).mockRejectedValueOnce(new Error('down'));
    await expect(registerRelease(FIX)).resolves.toBeUndefined();
  });
});

describe('which release a fix is in', () => {
  it('is the newest release registered when the issue was resolved', () => {
    expect(withFixRelease(resolved(), REGISTER).fixRegisteredAt).toBe(REGISTER[FIX]);
  });

  it('keeps what the screen stored at the time', () => {
    const workflow = resolved({ resolvedInRelease: OLD, fixRegisteredAt: REGISTER[OLD] });
    expect(withFixRelease(workflow, REGISTER).fixRegisteredAt).toBe(REGISTER[OLD]);
  });

  it('has no answer for a resolution older than the register', () => {
    const workflow = resolved({ resolvedAt: '2026-11-20T00:00:00.000Z' });
    expect(withFixRelease(workflow, REGISTER).fixRegisteredAt).toBeUndefined();
  });

  it('waits for the next release when the fix has not shipped', () => {
    const waiting = withFixRelease(
      resolved({ resolvedAt: '2026-12-06T00:00:00.000Z', resolvedInNextRelease: true }),
      REGISTER,
    );
    expect(waiting.awaitingNextRelease).toBe(true);
    expect(waiting.fixRegisteredAt).toBeUndefined();

    const shipped = withFixRelease(resolved({ resolvedInNextRelease: true }), REGISTER);
    expect(shipped.awaitingNextRelease).toBeUndefined();
    expect(shipped.fixRegisteredAt).toBe(REGISTER[NEXT]);
  });

  it('leaves an open issue alone', () => {
    const open: Workflow = { fingerprint: 'fp-1', status: 'open' };
    expect(withFixRelease(open, REGISTER)).toBe(open);
  });
});

describe('reopening', () => {
  it('stays resolved when only an older build hits it again', () => {
    // A tab left open on the old build, a day after the fix shipped.
    expect(statusOf(issue([[OLD, '2026-12-04T10:00:00.000Z']]), resolved())).toBe('resolved');
  });

  it('reopens when the release with the fix hits it', () => {
    expect(statusOf(issue([[FIX, '2026-12-04T10:00:00.000Z']]), resolved())).toBe('open');
  });

  it('reopens when a later release hits it', () => {
    expect(
      statusOf(
        issue([
          [OLD, '2026-12-04T10:00:00.000Z'],
          [NEXT, '2026-12-05T10:00:00.000Z'],
        ]),
        resolved(),
      ),
    ).toBe('open');
  });

  it('does not count a sighting in the fix release from before it was resolved', () => {
    expect(
      statusOf(
        issue([
          [FIX, '2026-12-03T08:30:00.000Z'],
          [OLD, '2026-12-04T10:00:00.000Z'],
        ]),
        resolved(),
      ),
    ).toBe('resolved');
  });

  it('does not count a release nobody trusted has named, until it is registered', () => {
    const unknown = 'ddddddd4';
    const seen = issue([[unknown, '2026-12-06T10:00:00.000Z']]);
    expect(statusOf(seen, resolved())).toBe('resolved');
    expect(statusOf(seen, resolved(), { ...REGISTER, [unknown]: '2026-12-06T09:00:00.000Z' })).toBe(
      'open',
    );
  });

  it('does not count a bundle from before reports carried a release', () => {
    expect(statusOf(issue([['', '2026-12-04T10:00:00.000Z']]), resolved())).toBe('resolved');
  });

  it('cannot reopen while it waits for the next release', () => {
    const workflow = resolved({
      resolvedAt: '2026-12-06T00:00:00.000Z',
      resolvedInNextRelease: true,
    });
    expect(statusOf(issue([[NEXT, '2026-12-06T10:00:00.000Z']]), workflow)).toBe('resolved');
  });

  it('falls back to "seen after resolved" for a resolution older than the register', () => {
    const workflow = resolved({ resolvedAt: '2026-11-20T00:00:00.000Z' });
    expect(statusOf(issue([[OLD, '2026-12-04T10:00:00.000Z']]), workflow)).toBe('open');
  });

  it('falls back to "seen after resolved" for an issue with no releases', () => {
    const server = { ...issue([]), lastSeenAt: '2026-12-04T10:00:00.000Z', releases: undefined };
    expect(statusOf(server, resolved())).toBe('open');
  });

  it('never stores a worked-out fix release when it reopens an issue', () => {
    const snapshot = combineSnapshots(
      createEmptyQualityIssueSnapshot(),
      [issue([[FIX, '2026-12-04T10:00:00.000Z']])],
      [],
      { 'fp-1': resolved() },
      REGISTER,
    );
    const workflowState = { 'fp-1': resolved() };
    const judgedBy = { 'fp-1': withFixRelease(resolved(), REGISTER) };
    const result = reopenRecurringWorkflows(snapshot.issues, workflowState, judgedBy);

    expect(result.changed).toBe(true);
    expect(result.workflowState['fp-1']).toMatchObject({ status: 'open', regressionCount: 1 });
    expect(result.workflowState['fp-1'].fixRegisteredAt).toBeUndefined();
    expect(result.workflowState['fp-1'].resolvedInRelease).toBeUndefined();
  });
});

describe('resolving on the screen', () => {
  const current = { release: FIX, registeredAt: REGISTER[FIX] };

  it('pins the newest release as the one the fix is in', () => {
    const workflow = mergeWorkflowState(
      undefined,
      { fingerprint: 'fp-1', status: 'resolved' },
      'admin',
      current,
    );
    expect(workflow).toMatchObject({ resolvedInRelease: FIX, fixRegisteredAt: REGISTER[FIX] });
  });

  it('keeps that release when a note is edited later', () => {
    const first = mergeWorkflowState(
      undefined,
      { fingerprint: 'fp-1', status: 'resolved' },
      'admin',
      current,
    );
    const edited = mergeWorkflowState(
      first,
      { fingerprint: 'fp-1', status: 'resolved', statusNote: 'Fixed in #606' },
      'admin',
      { release: NEXT, registeredAt: REGISTER[NEXT] },
    );
    expect(edited).toMatchObject({ resolvedInRelease: FIX, fixRegisteredAt: REGISTER[FIX] });
  });

  it('keeps that release when a later edit repeats that the fix is not in the next release', () => {
    const first = mergeWorkflowState(
      undefined,
      { fingerprint: 'fp-1', status: 'resolved' },
      'admin',
      current,
    );
    // The screen may send the box as it stands with a note edit. An unticked
    // box that was never ticked changes nothing, so the fix stays where it was.
    const edited = mergeWorkflowState(
      first,
      {
        fingerprint: 'fp-1',
        status: 'resolved',
        statusNote: 'Fixed in #606',
        resolvedInNextRelease: false,
      },
      'admin',
      { release: NEXT, registeredAt: REGISTER[NEXT] },
    );
    expect(edited).toMatchObject({ resolvedInRelease: FIX, fixRegisteredAt: REGISTER[FIX] });
  });

  it('pins the newest release when "in the next release" is unticked', () => {
    const waiting = mergeWorkflowState(
      undefined,
      { fingerprint: 'fp-1', status: 'resolved', resolvedInNextRelease: true },
      'admin',
      current,
    );
    const pinned = mergeWorkflowState(
      waiting,
      { fingerprint: 'fp-1', status: 'resolved', resolvedInNextRelease: false },
      'admin',
      { release: NEXT, registeredAt: REGISTER[NEXT] },
    );
    expect(pinned).toMatchObject({ resolvedInRelease: NEXT, fixRegisteredAt: REGISTER[NEXT] });
    expect(pinned.resolvedInNextRelease).toBeUndefined();
  });

  it('stores "in the next release" instead of a release', () => {
    const workflow = mergeWorkflowState(
      undefined,
      { fingerprint: 'fp-1', status: 'resolved', resolvedInNextRelease: true },
      'admin',
      current,
    );
    expect(workflow.resolvedInNextRelease).toBe(true);
    expect(workflow.fixRegisteredAt).toBeUndefined();
  });

  it('forgets the release when the issue is opened again', () => {
    const done = mergeWorkflowState(
      undefined,
      { fingerprint: 'fp-1', status: 'resolved' },
      'admin',
      current,
    );
    const reopened = mergeWorkflowState(done, { fingerprint: 'fp-1', status: 'open' }, 'admin');
    expect(reopened.resolvedInRelease).toBeUndefined();
    expect(reopened.fixRegisteredAt).toBeUndefined();
    expect(reopened.resolvedInNextRelease).toBeUndefined();
  });
});

describe('withRegisteredReleases', () => {
  it('says when each release was registered, and leaves the rest blank', () => {
    const seen = withRegisteredReleases(
      issue([
        [FIX, '2026-12-04T10:00:00.000Z'],
        ['ddddddd4', '2026-12-04T11:00:00.000Z'],
      ]),
      REGISTER,
    );
    expect(seen.releases?.find((r) => r.release === FIX)?.registeredAt).toBe(REGISTER[FIX]);
    expect(seen.releases?.find((r) => r.release === 'ddddddd4')?.registeredAt).toBeUndefined();
  });
});

describe('ignoring on the screen', () => {
  const until = '2027-01-01T00:00:00.000Z';

  it('stores the rule and when it was set', () => {
    const workflow = mergeWorkflowState(
      undefined,
      {
        fingerprint: 'fp-1',
        status: 'ignored',
        ignoreUntilAt: until,
        ignoreUntilOccurrences: null,
      },
      'admin',
    );
    expect(workflow).toMatchObject({ status: 'ignored', ignoreUntilAt: until });
    expect(workflow.ignoredAt).toBeTruthy();
    expect(workflow.ignoreUntilOccurrences).toBeUndefined();
    expect(workflow.acknowledgedAt).toBeUndefined();
  });

  it('keeps the rule when only the note changes', () => {
    const first = mergeWorkflowState(
      undefined,
      { fingerprint: 'fp-1', status: 'ignored', ignoreUntilAt: null, ignoreUntilOccurrences: 50 },
      'admin',
    );
    const edited = mergeWorkflowState(
      first,
      { fingerprint: 'fp-1', status: 'ignored', statusNote: 'Known third-party fault' },
      'admin',
    );
    expect(edited.ignoreUntilOccurrences).toBe(50);
    expect(edited.ignoredAt).toBe(first.ignoredAt);
  });

  it('replaces the rule when a new one is sent, including with "never"', () => {
    const first = mergeWorkflowState(
      undefined,
      { fingerprint: 'fp-1', status: 'ignored', ignoreUntilAt: null, ignoreUntilOccurrences: 50 },
      'admin',
    );
    const forGood = mergeWorkflowState(
      first,
      { fingerprint: 'fp-1', status: 'ignored', ignoreUntilAt: null, ignoreUntilOccurrences: null },
      'admin',
    );
    expect(forGood.status).toBe('ignored');
    expect(forGood.ignoreUntilOccurrences).toBeUndefined();
    expect(forGood.ignoreUntilAt).toBeUndefined();
  });

  it('drops the rule when the issue is no longer ignored', () => {
    const first = mergeWorkflowState(
      undefined,
      {
        fingerprint: 'fp-1',
        status: 'ignored',
        ignoreUntilAt: until,
        ignoreUntilOccurrences: null,
      },
      'admin',
    );
    const reopened = mergeWorkflowState(first, { fingerprint: 'fp-1', status: 'open' }, 'admin');
    expect(reopened.ignoredAt).toBeUndefined();
    expect(reopened.ignoreUntilAt).toBeUndefined();
  });

  it('an ignored issue that is seen again is not reopened as a regression', () => {
    const workflow = mergeWorkflowState(
      undefined,
      { fingerprint: 'fp-1', status: 'ignored' },
      'admin',
    );
    const result = reopenRecurringWorkflows(
      [
        {
          id: 'i',
          fingerprint: 'fp-1',
          source: 'runtime-client',
          category: 'runtime',
          priority: 'medium',
          severity: 'error',
          status: 'open',
          title: 't',
          message: 'm',
          firstSeenAt: '2026-01-01T00:00:00.000Z',
          lastSeenAt: '2099-01-01T00:00:00.000Z',
          occurrences: 5,
        },
      ],
      { 'fp-1': workflow },
    );
    expect(result.changed).toBe(false);
    expect(result.workflowState['fp-1'].status).toBe('ignored');
  });
});
