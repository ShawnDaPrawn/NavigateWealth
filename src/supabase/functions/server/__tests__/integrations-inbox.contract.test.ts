/**
 * The product-management Inbox reads the stored sync runs.
 *
 *   GET  /inbox?view=waiting|accepted|rejected — what still needs a decision, and what has one
 *   POST /inbox/:runId/reject     — sets a waiting run aside; publish then refuses it
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/integrations-inbox.contract.test.ts
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
});

const kvStore = new Map<string, unknown>();

vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async (key: string) => kvStore.get(key) ?? null),
  set: vi.fn(async (key: string, value: unknown) => {
    kvStore.set(key, value);
  }),
  setIfFieldEquals: vi.fn(
    async (key: string, value: Record<string, unknown>, field: string, equals: string) => {
      const current = kvStore.get(key) as Record<string, unknown> | undefined;
      if (!current || current[field] !== equals) return false;
      kvStore.set(key, value);
      return true;
    },
  ),
  getByPrefix: vi.fn(async (prefix: string) =>
    [...kvStore.entries()].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value),
  ),
}));

vi.mock('../stderr-logger.ts', () => ({
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

vi.mock('../auth-mw.ts', () => {
  const pass = async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => {
    c.set('userId', 'admin-1');
    return next();
  };
  return { requireAuth: pass, requireAdmin: pass };
});

const { default: inboxRoutes, inboxItem } = await import('../integrations-inbox-routes.ts');
const { default: uploadRoutes } = await import('../integrations-upload-routes.ts');

type Row = Record<string, unknown>;

const row = (id: string, over: Row = {}): Row => ({
  id,
  rowNumber: 1,
  rawData: {},
  mappedData: {},
  policyNumber: id,
  normalizedPolicyNumber: id,
  matchMethod: 'policy_number',
  matchStatus: 'matched',
  publishStatus: 'pending',
  autoPublishEligible: false,
  validationErrors: [],
  warnings: [],
  diffs: [{ fieldId: 'f1', fieldName: 'Fund value', oldValue: 1, newValue: 2 }],
  clientId: 'c1',
  policyId: `pol-${id}`,
  ...over,
});

function run(id: string, createdAt: string, rows: Row[], over: Row = {}) {
  kvStore.set(`sync-run:${id}`, {
    id,
    providerId: 'p1',
    providerName: 'Allan Gray',
    categoryId: 'retirement_post',
    fileName: `${id}.csv`,
    source: 'portal',
    status: 'staged',
    createdAt,
    updatedAt: createdAt,
    mappingVersion: 'v1',
    autoPublish: false,
    summary: {},
    rows,
    ...over,
  });
}

async function inbox(view: 'waiting' | 'accepted' | 'rejected') {
  const res = await inboxRoutes.request(`/inbox?view=${view}`);
  expect(res.status).toBe(200);
  return (await res.json()) as {
    items: Array<Record<string, unknown>>;
    waitingCount: number;
    waitingByProvider: Record<string, number>;
  };
}

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  // Two changes ready, one policy not found.
  run('older', '2026-04-01T00:00:00.000Z', [
    row('a'),
    row('b'),
    row('c', { matchStatus: 'unmatched', policyId: undefined, clientId: undefined, diffs: [] }),
  ]);
  run('newer', '2026-04-20T00:00:00.000Z', [row('d')]);
  // Read, but nothing on the policy changed.
  run('same', '2026-04-10T00:00:00.000Z', [row('e', { diffs: [] })]);
  // Already published.
  run('done', '2026-03-01T00:00:00.000Z', [row('f', { publishStatus: 'published' })], {
    status: 'published',
  });
  // The portfolio table publishes in the same call, so it never waits.
  run('table', '2026-04-25T00:00:00.000Z', [row('g')], { source: 'portfolio_table' });
  kvStore.set('sync-run:broken', { id: 'broken' });
});

describe('GET /inbox', () => {
  it('lists what is waiting, newest first, with what is ready and what to check', async () => {
    const body = await inbox('waiting');
    expect(body.waitingCount).toBe(2);
    expect(body.waitingByProvider).toEqual({ p1: 2 });
    expect(body.items.map((item) => item.id)).toEqual(['newer', 'older']);
    expect(body.items[1]).toMatchObject({
      state: 'waiting',
      providerName: 'Allan Gray',
      totalRows: 3,
      ready: 2,
      toCheck: 1,
      accepted: 0,
    });
    expect(body.items[1]).not.toHaveProperty('rows');
  });

  it('puts accepted, unchanged and portfolio-table runs under accepted', async () => {
    const body = await inbox('accepted');
    expect(body.waitingCount).toBe(2);
    expect(body.items.map((item) => [item.id, item.state])).toEqual([
      ['table', 'no_changes'],
      ['same', 'no_changes'],
      ['done', 'accepted'],
    ]);
  });
});

describe('POST /inbox/:runId/reject', () => {
  it('sets a waiting run aside, records who did it, and moves it to rejected', async () => {
    const res = await inboxRoutes.request('/inbox/older/reject', { method: 'POST' });
    expect(res.status).toBe(200);
    const stored = kvStore.get('sync-run:older') as Record<string, unknown>;
    expect(stored).toMatchObject({ status: 'rejected', rejectedBy: 'admin-1' });
    expect(typeof stored.rejectedAt).toBe('string');

    expect((await inbox('waiting')).items.map((item) => item.id)).toEqual(['newer']);
    expect((await inbox('rejected')).items.map((item) => [item.id, item.state])).toEqual([
      ['older', 'rejected'],
    ]);
    expect((await inbox('accepted')).items.map((item) => item.id)).not.toContain('older');
  });

  it('refuses to reject a run that changed after it was read', async () => {
    const kv = await import('../kv_store.tsx');
    vi.mocked(kv.setIfFieldEquals).mockImplementationOnce(async () => false);
    const res = await inboxRoutes.request('/inbox/older/reject', { method: 'POST' });
    expect(res.status).toBe(409);
    expect((kvStore.get('sync-run:older') as Record<string, unknown>).status).toBe('staged');
  });

  it('refuses a run that is not waiting, and one that does not exist', async () => {
    expect((await inboxRoutes.request('/inbox/done/reject', { method: 'POST' })).status).toBe(409);
    expect((await inboxRoutes.request('/inbox/missing/reject', { method: 'POST' })).status).toBe(
      404,
    );
  });

  it('refuses a run whose changes are being accepted, and publish refuses it too', async () => {
    const stored = kvStore.get('sync-run:newer') as Record<string, unknown>;
    kvStore.set('sync-run:newer', { ...stored, publishingAt: new Date().toISOString() });
    expect((await inboxRoutes.request('/inbox/newer/reject', { method: 'POST' })).status).toBe(409);
    const res = await uploadRoutes.request('/sync-runs/newer/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'p1', categoryId: 'retirement_post' }),
    });
    expect(res.status).toBe(409);
    expect((kvStore.get('sync-run:newer') as Record<string, unknown>).status).toBe('staged');
  });

  it('lets a run be decided again once a stalled publish claim has lapsed', async () => {
    const stored = kvStore.get('sync-run:newer') as Record<string, unknown>;
    kvStore.set('sync-run:newer', { ...stored, publishingAt: '2026-01-01T00:00:00.000Z' });
    expect((await inboxRoutes.request('/inbox/newer/reject', { method: 'POST' })).status).toBe(200);
  });

  it('does not publish when a reject won the race for the version it read', async () => {
    const kv = await import('../kv_store.tsx');
    // The reject landed between the publish reading the run and claiming it.
    vi.mocked(kv.setIfFieldEquals).mockImplementationOnce(async () => false);
    const res = await uploadRoutes.request('/sync-runs/newer/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'p1', categoryId: 'retirement_post' }),
    });
    expect(res.status).toBe(409);
    expect(vi.mocked(kv.set).mock.calls.some(([key]) => String(key).startsWith('policies:'))).toBe(
      false,
    );
  });

  it('releases its claim once a publish is saved', async () => {
    const res = await uploadRoutes.request('/sync-runs/newer/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'p1', categoryId: 'retirement_post' }),
    });
    expect(res.status).toBe(200);
    expect(kvStore.get('sync-run:newer')).not.toHaveProperty('publishingAt');
  });

  it('stops a rejected run from being published', async () => {
    await inboxRoutes.request('/inbox/newer/reject', { method: 'POST' });
    const res = await uploadRoutes.request('/sync-runs/newer/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'p1', categoryId: 'retirement_post' }),
    });
    expect(res.status).toBe(409);
    expect((kvStore.get('sync-run:newer') as Record<string, unknown>).status).toBe('rejected');
  });
});

describe('inboxItem for a statement', () => {
  const statementRun = (held: unknown[], rows: Row[]) =>
    ({
      id: 's1',
      providerId: 'ag',
      providerName: 'Allan Gray',
      categoryId: 'retirement_pre',
      fileName: 'Nov statement.pdf',
      source: 'statement',
      status: 'staged',
      createdAt: '2026-12-03T12:20:00.000Z',
      updatedAt: '2026-12-03T12:20:00.000Z',
      rows,
      statement: { storageKey: 'k', statementDate: null, model: 'm', readings: {}, held },
    }) as unknown as Parameters<typeof inboxItem>[0];
  const heldReading = {
    fieldId: 'ra',
    fieldName: 'Retirement Age',
    value: '55',
    page: 2,
    confidence: 0.4,
  };

  it('waits while a reading held back has not been checked, though nothing else changed', () => {
    const item = inboxItem(statementRun([heldReading], [row('AG1', { diffs: [] })]));
    expect(item).toMatchObject({ state: 'waiting', ready: 0, toCheck: 0 });
  });

  it('changes nothing, and waits for no one, when nothing was held back', () => {
    expect(inboxItem(statementRun([], [row('AG1', { diffs: [] })])).state).toBe('no_changes');
  });
});
