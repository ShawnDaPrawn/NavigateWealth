/**
 * Merged issues: the table of pointers, the two routes that write it, and
 * the list read that folds merged issues together.
 *
 * WHAT MATTERS HERE
 * 1. Only an admin can merge or unmerge.
 * 2. A merge only ever points at an issue that is on the list, and only
 *    between errors caught while the app runs.
 * 3. Merging rewrites nothing: the list is folded when it is read, and
 *    unmerging is deleting one row.
 * 4. If the table cannot be read, the list still loads, unmerged.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/quality-issue-merges.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Context, Next } from 'hono';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://test.supabase.co' : 'test') },
  };
});

// Table reads and writes go through a query builder. This one records each
// call and answers with the next queued result when awaited.
const table = vi.hoisted(() => {
  const state = {
    calls: [] as Array<{ table: string; steps: Array<[string, ...unknown[]]> }>,
    results: [] as Array<{ data: unknown; error: { message: string } | null }>,
  };
  function from(name: string) {
    const steps: Array<[string, ...unknown[]]> = [];
    state.calls.push({ table: name, steps });
    const builder: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'order', 'limit', 'upsert', 'delete']) {
      builder[method] = (...args: unknown[]) => {
        steps.push([method, ...args]);
        return builder;
      };
    }
    builder.then = (resolve: (value: unknown) => unknown) =>
      resolve(state.results.shift() ?? { data: [], error: null });
    return builder;
  }
  return { state, from };
});
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: vi.fn(() => ({ rpc: vi.fn(), from: table.from })),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', () => {
  const requireAdmin = async (c: Context, next: Next) => {
    if (c.req.header('x-test-role') !== 'admin') return c.json({ error: 'Forbidden' }, 403);
    c.set('user', { id: 'admin-1' });
    await next();
  };
  return { requireAdmin, requireAuth: requireAdmin };
});

const { kvStore } = await import('./helpers/contract-harness.ts');
const app = (await import('../quality-issues-routes.ts')).default;
const { loadIssueMerges, loadIssueMergesOrNone, mergeIssue, unmergeIssue } =
  await import('../quality-issue-merges.ts');
const { ISSUE_WORKFLOW_KEY, RUNTIME_CLIENT_ISSUES_KEY, LATEST_SNAPSHOT_KEY } =
  await import('../quality-issues-normalize.ts');

const asAdmin = { headers: { 'x-test-role': 'admin', 'content-type': 'application/json' } };
const CHROME = 'runtime-client:chrome-wording';
const SAFARI = 'runtime-client:safari-wording';
const BUILD = 'build:type-error';

const runtimeIssue = (fingerprint: string, overrides: Record<string, unknown> = {}) => ({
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
  lastSeenAt: '2026-12-05T10:00:00.000Z',
  occurrences: 3,
  ...overrides,
});

const rows = (merges: Record<string, string>) => ({
  data: Object.entries(merges).map(([alias_fingerprint, primary_fingerprint]) => ({
    alias_fingerprint,
    primary_fingerprint,
  })),
  error: null,
});

function seedIssues() {
  kvStore.set(RUNTIME_CLIENT_ISSUES_KEY, [
    runtimeIssue(CHROME, { occurrences: 4 }),
    runtimeIssue(SAFARI, { occurrences: 6, lastSeenAt: '2026-12-06T10:00:00.000Z' }),
  ]);
}

const post = (path: string, body: unknown, init: RequestInit = asAdmin) =>
  app.request(path, { ...init, method: 'POST', body: JSON.stringify(body) });

const writes = () =>
  table.state.calls.filter((call) =>
    call.steps.some(([method]) => method === 'upsert' || method === 'delete'),
  );

beforeEach(() => {
  kvStore.clear();
  table.state.calls.length = 0;
  table.state.results.length = 0;
});

describe('loadIssueMerges', () => {
  it('reads the pointers as alias → primary', async () => {
    table.state.results.push(rows({ [SAFARI]: CHROME }));

    expect(await loadIssueMerges()).toEqual({ [SAFARI]: CHROME });
    expect(table.state.calls[0].table).toBe('quality_issue_merges');
  });

  it('leaves out a row that is not a pointer', async () => {
    table.state.results.push({
      data: [
        { alias_fingerprint: 'a', primary_fingerprint: 'p' },
        { alias_fingerprint: 'self', primary_fingerprint: 'self' },
        { alias_fingerprint: 7, primary_fingerprint: 'p' },
        { alias_fingerprint: 'b', primary_fingerprint: null },
      ],
      error: null,
    });

    expect(await loadIssueMerges()).toEqual({ a: 'p' });
  });

  it('fails loudly when the table cannot be read', async () => {
    table.state.results.push({ data: null, error: { message: 'permission denied' } });
    await expect(loadIssueMerges()).rejects.toThrow(/Reading issue merges failed/);
  });

  it('answers "none" for a read of the list, so the list still loads', async () => {
    table.state.results.push({ data: null, error: { message: 'permission denied' } });
    expect(await loadIssueMergesOrNone()).toEqual({});
  });
});

describe('mergeIssue and unmergeIssue', () => {
  it('writes one pointer, with who merged it', async () => {
    table.state.results.push(rows({}));

    const result = await mergeIssue(SAFARI, CHROME, 'admin-1');

    expect(result).toEqual({ ok: true, primary: CHROME, merged: [SAFARI] });
    const [, write] = table.state.calls;
    expect(write.steps[0][0]).toBe('upsert');
    expect(write.steps[0][1]).toEqual([
      expect.objectContaining({
        alias_fingerprint: SAFARI,
        primary_fingerprint: CHROME,
        merged_by: 'admin-1',
      }),
    ]);
    expect(write.steps[0][2]).toEqual({ onConflict: 'alias_fingerprint' });
  });

  it('moves what was merged into the issue along with it, so pointers never chain', async () => {
    table.state.results.push(rows({ 'runtime-client:firefox-wording': SAFARI }));

    const result = await mergeIssue(SAFARI, CHROME);

    expect(result.ok && [...result.merged].sort()).toEqual([
      'runtime-client:firefox-wording',
      SAFARI,
    ]);
    const written = table.state.calls[1].steps[0][1] as Array<Record<string, unknown>>;
    expect(written.every((row) => row.primary_fingerprint === CHROME)).toBe(true);
  });

  it('writes nothing for a merge that changes nothing', async () => {
    table.state.results.push(rows({ [SAFARI]: CHROME }));

    expect(await mergeIssue(SAFARI, CHROME)).toEqual({ ok: false, reason: 'same' });
    expect(writes()).toHaveLength(0);
  });

  it('fails loudly when the write is refused', async () => {
    table.state.results.push(rows({}));
    table.state.results.push({ data: null, error: { message: 'violates check' } });
    await expect(mergeIssue(SAFARI, CHROME)).rejects.toThrow(/Merging issues failed/);
  });

  it('unmerges by deleting the one pointer', async () => {
    await unmergeIssue(SAFARI);
    expect(table.state.calls[0].steps).toEqual([['delete'], ['eq', 'alias_fingerprint', SAFARI]]);
  });
});

describe('GET / with merged issues', () => {
  it('shows the two as one issue, counts added up, under the primary', async () => {
    seedIssues();
    table.state.results.push(rows({ [SAFARI]: CHROME }));

    const res = await app.request('/', asAdmin);
    const body = (await res.json()) as {
      snapshot: { issues: Array<Record<string, unknown>> };
    };

    expect(res.status).toBe(200);
    expect(body.snapshot.issues).toHaveLength(1);
    expect(body.snapshot.issues[0]).toMatchObject({
      fingerprint: CHROME,
      occurrences: 10,
      lastSeenAt: '2026-12-06T10:00:00.000Z',
      mergedIssues: [expect.objectContaining({ fingerprint: SAFARI, occurrences: 6 })],
    });
  });

  it('keeps the primary’s own status and owner for the group', async () => {
    seedIssues();
    kvStore.set(ISSUE_WORKFLOW_KEY, {
      [CHROME]: { fingerprint: CHROME, status: 'acknowledged', ownerName: 'Thandi' },
      [SAFARI]: { fingerprint: SAFARI, status: 'ignored' },
    });
    table.state.results.push(rows({ [SAFARI]: CHROME }));

    const res = await app.request('/', asAdmin);
    const body = (await res.json()) as {
      snapshot: { issues: Array<Record<string, unknown>> };
    };

    expect(body.snapshot.issues[0]).toMatchObject({
      fingerprint: CHROME,
      status: 'acknowledged',
      ownerName: 'Thandi',
    });
  });

  it('keeps the group under the primary, with its status and owner, after the primary has aged out', async () => {
    // Only the merged issue is still stored. Its events are counted under
    // CHROME in the database, so that is the row the list must show.
    kvStore.set(RUNTIME_CLIENT_ISSUES_KEY, [
      runtimeIssue(SAFARI, { occurrences: 6, lastSeenAt: '2026-12-06T10:00:00.000Z' }),
    ]);
    kvStore.set(ISSUE_WORKFLOW_KEY, {
      [CHROME]: { fingerprint: CHROME, status: 'acknowledged', ownerName: 'Thandi' },
    });
    table.state.results.push(rows({ [SAFARI]: CHROME }));

    const res = await app.request('/', asAdmin);
    const body = (await res.json()) as {
      snapshot: { issues: Array<Record<string, unknown>> };
    };

    expect(body.snapshot.issues).toHaveLength(1);
    expect(body.snapshot.issues[0]).toMatchObject({
      fingerprint: CHROME,
      title: `Title of ${SAFARI}`,
      occurrences: 6,
      status: 'acknowledged',
      ownerName: 'Thandi',
      mergedIssues: [expect.objectContaining({ fingerprint: SAFARI })],
    });
  });

  it('still loads the list, unmerged, when the merges cannot be read', async () => {
    seedIssues();
    table.state.results.push({ data: null, error: { message: 'timeout' } });

    const res = await app.request('/', asAdmin);
    const body = (await res.json()) as { snapshot: { issues: unknown[] } };

    expect(res.status).toBe(200);
    expect(body.snapshot.issues).toHaveLength(2);
  });
});

describe('POST /merges', () => {
  it('is for admins only', async () => {
    seedIssues();
    const res = await post('/merges', { from: SAFARI, into: CHROME }, { headers: {} });
    expect(res.status).toBe(403);
    expect(table.state.calls).toHaveLength(0);
  });

  it('merges one listed runtime issue into another', async () => {
    seedIssues();

    const res = await post('/merges', { from: SAFARI, into: CHROME });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, primary: CHROME, merged: [SAFARI] });
    expect(writes()).toHaveLength(1);
    expect(writes()[0].steps[0][1]).toEqual([
      expect.objectContaining({
        alias_fingerprint: SAFARI,
        primary_fingerprint: CHROME,
        merged_by: 'admin-1',
      }),
    ]);
  });

  it('refuses an issue merged into itself, or a body without two issues', async () => {
    seedIssues();
    for (const body of [{ from: CHROME, into: CHROME }, { from: SAFARI }, {}, null, 'x']) {
      const res = await post('/merges', body);
      expect(res.status).toBe(400);
    }
    expect(table.state.calls).toHaveLength(0);
  });

  it('refuses an issue that is not on the list', async () => {
    seedIssues();
    const res = await post('/merges', { from: 'runtime-client:long-gone', into: CHROME });
    expect(res.status).toBe(404);
    expect(writes()).toHaveLength(0);
  });

  it('refuses a finding that is not an error caught while the app runs', async () => {
    seedIssues();
    kvStore.set(LATEST_SNAPSHOT_KEY, {
      generatedAt: '2026-12-06T08:00:00.000Z',
      issues: [runtimeIssue(BUILD, { source: 'build', category: 'build', severity: 'error' })],
    });
    const listed = (await (await app.request('/', asAdmin)).json()) as {
      snapshot: { issues: Array<{ fingerprint: string; source: string }> };
    };
    const finding = listed.snapshot.issues.find((issue) => issue.source === 'build');
    expect(finding).toBeTruthy();
    table.state.calls.length = 0;

    for (const body of [
      { from: finding?.fingerprint, into: CHROME },
      { from: CHROME, into: finding?.fingerprint },
    ]) {
      const res = await post('/merges', body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toMatch(/while the app runs/);
    }
    expect(writes()).toHaveLength(0);
  });

  it('answers 409 when the target already holds as many merged issues as it can', async () => {
    const extra = Array.from({ length: 25 }, (_, index) => `runtime-client:alias-${index}`);
    kvStore.set(RUNTIME_CLIENT_ISSUES_KEY, [runtimeIssue(CHROME), runtimeIssue(SAFARI)]);
    const full = rows(Object.fromEntries(extra.map((alias) => [alias, CHROME])));
    table.state.results.push(full, full);

    const res = await post('/merges', { from: SAFARI, into: CHROME });

    expect(res.status).toBe(409);
    expect(writes()).toHaveLength(0);
  });

  it('archives the to-do the merged issue had, and leaves the primary’s alone', async () => {
    seedIssues();
    const todo = (id: string) => ({
      id,
      title: `[Runtime] ${id}`,
      status: 'new',
      priority: 'high',
      created_by: 'issue-manager-automation',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
      sort_order: 0,
      tags: ['issue-manager'],
    });
    kvStore.set('task:t-safari', todo('t-safari'));
    kvStore.set('task:t-chrome', todo('t-chrome'));
    kvStore.set(ISSUE_WORKFLOW_KEY, {
      [SAFARI]: { fingerprint: SAFARI, status: 'open', linkedTaskId: 't-safari' },
      [CHROME]: { fingerprint: CHROME, status: 'open', linkedTaskId: 't-chrome' },
    });

    const res = await post('/merges', { from: SAFARI, into: CHROME });

    expect(res.status).toBe(200);
    expect((kvStore.get('task:t-safari') as { status: string }).status).not.toBe('new');
    expect((kvStore.get('task:t-chrome') as { status: string }).status).toBe('new');
  });
});

describe('POST /merges/remove', () => {
  it('is for admins only', async () => {
    const res = await post('/merges/remove', { fingerprint: SAFARI }, { headers: {} });
    expect(res.status).toBe(403);
    expect(table.state.calls).toHaveLength(0);
  });

  it('deletes the pointer of a merged issue', async () => {
    table.state.results.push(rows({ [SAFARI]: CHROME }));

    const res = await post('/merges/remove', { fingerprint: SAFARI });

    expect(res.status).toBe(200);
    expect(writes()).toHaveLength(1);
    expect(writes()[0].steps).toEqual([['delete'], ['eq', 'alias_fingerprint', SAFARI]]);
  });

  it('answers 404 for an issue that is not merged, and deletes nothing', async () => {
    table.state.results.push(rows({ [SAFARI]: CHROME }));

    const res = await post('/merges/remove', { fingerprint: CHROME });

    expect(res.status).toBe(404);
    expect(writes()).toHaveLength(0);
  });

  it('refuses a body without a fingerprint', async () => {
    const res = await post('/merges/remove', {});
    expect(res.status).toBe(400);
    expect(table.state.calls).toHaveLength(0);
  });
});
