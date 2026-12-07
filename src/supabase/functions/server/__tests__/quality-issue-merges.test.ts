/**
 * Merged issues: the table of pointers, and the list read that folds merged
 * issues together.
 *
 * WHAT MATTERS HERE
 * 1. Merging rewrites nothing: the list is folded when it is read.
 * 2. The issue merged into keeps its own status and owner for the group.
 * 3. If the table cannot be read, the list still loads, unmerged.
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
const { loadIssueMerges, loadIssueMergesOrNone } = await import('../quality-issue-merges.ts');
const { ISSUE_WORKFLOW_KEY, RUNTIME_CLIENT_ISSUES_KEY } =
  await import('../quality-issues-normalize.ts');

const asAdmin = { headers: { 'x-test-role': 'admin' } };
const CHROME = 'runtime-client:chrome-wording';
const SAFARI = 'runtime-client:safari-wording';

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
