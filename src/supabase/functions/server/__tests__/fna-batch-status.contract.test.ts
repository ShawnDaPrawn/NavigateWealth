import { afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { resetFnaHarness, seedFnaUser, fnaAssignments } from './helpers/fna-routes-harness.ts';
import batch from '../fna-batch-status-routes.ts';
import intake from '../fna-intake-routes.ts';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => undefined } }));
afterAll(() => {
  vi.unstubAllGlobals();
});
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeFnaSupabaseMock(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../fna-intake-adviser-resolver.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAdviserResolverMock(),
);

const audit = vi.hoisted(() => vi.fn());
const inbox = vi.hoisted(() => vi.fn());
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: audit } }));
vi.mock('../communication-service.ts', () => ({
  CommunicationService: class {
    sendMessage = inbox;
  },
}));

const client = '11111111-2222-4333-8444-555555555555';
const path = '/client/' + client;
const risk = 'risk_planning_fna:' + client + ':latest';
const retirement = 'retirement_fna:' + client + ':latest';
const medical = 'medical-fna:client_' + client + '_';
const draft = '/medical/draft/' + client;
const consent = { consentAccepted: true };

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  resetFnaHarness();
  seedFnaUser('t', { id: client, role: 'client' });
  fnaAssignments.set(client, 'adviser');
});

async function statuses() {
  const res = await request(batch, path);
  expect(res.status).toBe(200);
  return (await res.json()).data;
}

async function call(method: string, url: string, body?: object, status = 200) {
  const res = await request(intake, url, { method, body });
  const result = await res.json();
  expect(res.status, JSON.stringify(result)).toBe(status);
  return result.data;
}

describe('combined needs analysis status', () => {
  it('orders publications across both medical key formats by publication date then version', async () => {
    const published = { status: 'published' };
    const earlier = { ...published, version: 8, publishedAt: '2024-01-01' };
    const latest = { ...published, version: 2, publishedAt: '2025-01-01' };
    kvStore.set('medical-fna:client:' + client + ':old', earlier);
    kvStore.set(medical + 'legacy', published);
    kvStore.set(medical + 'first', { ...latest, version: 1 });
    kvStore.set(medical + 'second', latest);
    kvStore.set(medical + 'newer', { status: 'draft', updatedAt: '2026-01-01' });
    kvStore.set(risk, published);
    kvStore.set(retirement, { status: 'draft' });
    kvStore.set('tax-planning-fna:client:' + client + ':old', { status: 'archived' });
    kvStore.set('investment-ina:client:other:foreign', published);
    const empty = { status: 'not_started', data: null };
    expect(await statuses()).toEqual([
      { key: 'risk', status: 'published', data: published },
      { key: 'medical', status: 'published', data: latest },
      { key: 'retirement', status: 'draft', data: {} },
      { key: 'investment', ...empty },
      { key: 'estate', ...empty },
      { key: 'tax', ...empty },
    ]);
  });

  it('tells the client that a draft exists, and shows its contents to the practice only', async () => {
    const dates = { createdAt: '2026-01-01', updatedAt: '2026-01-02' };
    const unfinished = { status: 'draft', ...dates, results: { shortfall: 1 }, notes: 'Ask again' };
    const why = { reason: 'For the file' };
    kvStore.set(medical + 'first', unfinished);
    kvStore.set(risk, { status: 'published', adjustments: { life: { overrideValue: 2, ...why } } });
    const adjustments = { life: { overrideValue: 2 } };
    expect(await statuses()).toEqual(
      expect.arrayContaining([
        { key: 'medical', status: 'draft', data: dates },
        { key: 'risk', status: 'published', data: { status: 'published', adjustments } },
      ]),
    );
    seedFnaUser('t', { id: 'adviser', role: 'adviser' });
    expect(await statuses()).toContainEqual({ key: 'medical', status: 'draft', data: unfinished });
  });

  it('finds a risk or retirement draft, which only the client list names', async () => {
    seedFnaUser('t', { id: 'adviser', role: 'adviser' });
    const listed = (prefix: string, rows: object[]) => {
      rows.forEach((row, i) => kvStore.set(prefix + i, { id: i, ...row }));
      // The last one was deleted since; its id is still on the list.
      kvStore.set(prefix + client + ':list', [...rows.map((_, i) => String(i)), 'gone']);
    };
    const draft = { status: 'draft', createdAt: '2026-01-01' };
    listed('risk_planning_fna:', [
      { status: 'archived' },
      draft,
      { ...draft, updatedAt: '2026-02-01' },
    ]);
    listed('retirement_fna:', [{ status: 'archived' }]);
    expect(await statuses()).toEqual(
      expect.arrayContaining([
        { key: 'risk', status: 'draft', data: expect.objectContaining({ id: 2 }) },
        { key: 'retirement', status: 'not_started', data: null },
      ]),
    );
    // What the client is told of it: that it exists, and when.
    seedFnaUser('t', { id: client, role: 'client' });
    const dates = { createdAt: '2026-01-01', updatedAt: '2026-02-01' };
    expect(await statuses()).toContainEqual({ key: 'risk', status: 'draft', data: dates });
    // A published analysis stands while the next one is being prepared.
    kvStore.set(risk, { status: 'published', version: 1 });
    expect(await statuses()).toContainEqual({
      key: 'risk',
      status: 'published',
      data: { status: 'published', version: 1 },
    });
  });

  it('ranks drafts by last edit, falling back to creation date and version', async () => {
    seedFnaUser('t', { id: 'adviser', role: 'adviser' });
    const prefix = 'investment-ina:client:' + client + ':';
    const first = { status: 'draft', createdAt: '2025-01-01', version: 8 };
    const newer = { ...first, createdAt: '2024-01-01', updatedAt: '2026-01-01', version: 2 };
    const highest = { ...newer, version: 3 };
    const rows = [{ status: 'draft' }, first, newer, highest];
    rows.forEach((row, i) => kvStore.set(prefix + i, row));
    expect(await statuses()).toContainEqual({ key: 'investment', status: 'draft', data: highest });
  });

  it('keeps a damaged module isolated and denies callers outside the client book', async () => {
    kvStore.set(medical + 'broken', null);
    expect(await statuses()).toContainEqual({ key: 'medical', status: 'error', data: null });
    expect((await request(batch, path, { auth: false })).status).toBe(401);
    seedFnaUser('t', { id: 'unassigned', role: 'adviser' });
    expect((await request(batch, path)).status).toBe(403);
  });

  it('shows only intake progress over a draft and gives a publication priority over either', async () => {
    const inputs = { age: 0, hasChildren: false, notes: '', other: null, plans: [] };
    const saved = await call('PUT', '/risk/draft/' + client, { inputs });
    kvStore.set(risk, { status: 'draft', inputs });
    expect(await statuses()).toContainEqual({
      key: 'risk',
      status: 'client_draft',
      intakeSessionId: saved.id,
      data: { progressPercent: 40, updatedAt: saved.updatedAt, requestInfoAt: null },
    });
    await call('POST', '/session/' + saved.id + '/submit', consent);
    expect(await statuses()).toContainEqual(
      expect.objectContaining({ key: 'risk', status: 'submitted' }),
    );
    const published = { status: 'published', version: 3 };
    kvStore.set(risk, published);
    expect(await statuses()).toContainEqual({ key: 'risk', status: 'published', data: published });
  });
});

describe('medical intake and adviser review', () => {
  it('keeps a single pending submission through retries and returns it to the client for corrections', async () => {
    const first = await call('PUT', draft, { inputs: {} });
    const saved = await call('PUT', draft, { inputs: { age: 43 } });
    expect(saved).toMatchObject({ id: first.id, progressPercent: 100 });
    expect(await call('GET', draft)).toEqual(saved);
    const base = '/session/' + saved.id;
    await call('POST', base + '/submit', { consentAccepted: false }, 400);
    const submitted = await call('POST', base + '/submit', consent);
    expect(await call('POST', base + '/submit', consent)).toEqual(submitted);
    expect(await call('GET', '/medical/status/' + client)).toMatchObject({
      submittedBy: { id: client, email: '' },
    });
    await call('PUT', draft, { inputs: {} }, 409);
    expect(audit).toHaveBeenCalledTimes(1);
    expect(inbox).toHaveBeenCalledWith(
      'system',
      expect.objectContaining({ recipients: ['adviser'] }),
    );
    expect(await statuses()).toContainEqual({
      key: 'medical',
      status: 'submitted',
      intakeSessionId: first.id,
      data: {
        progressPercent: 100,
        submittedAt: submitted.submittedAt,
        updatedAt: submitted.updatedAt,
      },
    });
    await call('POST', base + '/request-info', {}, 403);
    await call('POST', base + '/accept', {}, 403);
    seedFnaUser('t', { id: 'staff', role: 'admin' });
    expect(await call('GET', '/queue/list')).toMatchObject([{ id: first.id }]);
    const returned = await call('POST', base + '/request-info');
    expect(returned).toMatchObject({
      status: 'client_draft',
      consentAcceptedAt: null,
      submittedBy: null,
    });
    expect(await call('GET', '/queue/list')).toEqual([]);
    expect(await statuses()).toContainEqual(
      expect.objectContaining({
        key: 'medical',
        status: 'client_draft',
        data: expect.objectContaining({ requestInfoAt: returned.requestInfoAt }),
      }),
    );
  });

  it('checks input size, domain and rate limits before writing new answers', async () => {
    await call('GET', '/medical/status/bad', undefined, 422);
    await call('GET', '/unknown/status/' + client, undefined, 400);
    await call('GET', '/unknown/draft/' + client, undefined, 400);
    await call('PUT', '/unknown/draft/' + client, { inputs: {} }, 400);
    await call('PUT', draft, { inputs: { text: 'a'.repeat(256001) } }, 400);
    expect(await call('GET', draft)).toBeNull();
    const key = 'rate_limit:fna-intake:draft:' + client;
    kvStore.set(key, { timestamps: Array(60).fill(Date.now()) });
    await call('PUT', draft, { inputs: {} }, 429);
    expect(await call('GET', draft)).toBeNull();
  });
});
