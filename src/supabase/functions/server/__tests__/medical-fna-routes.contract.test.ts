import { afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { fnaAssignments, resetFnaHarness, seedFnaUser } from './helpers/fna-routes-harness.ts';
import app from '../medical-fna-routes.ts';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => 'test' } }));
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

const prefill = vi.hoisted(() => vi.fn());
const snapshot = vi.hoisted(() => vi.fn().mockResolvedValue(null));
vi.mock('../form-prefill-auto-populate.ts', () => ({
  medicalStep1AutoPopulateFromResolver: prefill,
}));
vi.mock('../net-worth-snapshot-service.ts', () => ({
  NetWorthSnapshotService: class {
    autoSnapshotFromKV = snapshot;
  },
}));

const clientId = '10000000-0000-4000-8000-000000000001';
const client = '/client/' + clientId;
const latest = client + '/latest-published';
const draft = { clientId, status: 'draft', inputs: { currentAge: 40 } };

async function call(method: string, path: string, body?: unknown, status = 200) {
  const res = await request(app, path, { method, body });
  const result = await res.json();
  expect(res.status, JSON.stringify(result)).toBe(status);
  return result.data;
}

/** An analysis as it stands before the wizard's last step. */
async function calculated() {
  const { id } = await call('POST', '/create', { clientId });
  return call('PUT', '/results/' + id, { results: { recommendedPremium: 2200 } });
}

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  resetFnaHarness();
  seedFnaUser('t', { role: 'adviser', id: 'staff' });
  fnaAssignments.set(clientId, 'staff');
  prefill.mockResolvedValue({});
});

describe('medical needs analysis', () => {
  it('starts a draft without a single answer that nobody gave', async () => {
    // A draft used to start from a made-up client: 35 years old, single, four doctor's
    // visits a year, a comprehensive plan. The client was shown those as their own.
    const created = await call('POST', '/create', { clientId });
    expect(created).toMatchObject({
      clientId,
      createdBy: 'staff',
      version: 1,
      status: 'draft',
      inputs: {},
      results: null,
    });
    expect(created.inputs).toEqual({});
    expect(kvStore.get('medical-fna:' + created.id)).toEqual(created);

    const answers = { currentAge: 42, existingPlanType: 'Hospital', childrenCount: 2 };
    expect((await call('PUT', '/inputs/' + created.id, answers)).inputs).toEqual(answers);
  });

  it('offers what is on file for the first step, and says so when that cannot be read', async () => {
    const onFile = { currentAge: 42, existingTotalPremium: 1200, childrenCount: 2 };
    prefill.mockResolvedValueOnce({ ...onFile, existingPlanType: undefined });
    expect(await call('GET', client + '/auto-populate')).toEqual(onFile);
    expect(prefill).toHaveBeenCalledWith(clientId);

    prefill.mockRejectedValueOnce(new Error('offline'));
    await call('GET', client + '/auto-populate', undefined, 500);
  });

  it('validates identity and assignment before reading medical data or writing records', async () => {
    await call('POST', '/create', { clientId: 'bad' }, 400);
    fnaAssignments.clear();
    await call('POST', '/create', { clientId }, 403);
    await call('GET', client + '/auto-populate', undefined, 403);
    expect(prefill).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });

  it('orders both key formats by creation date and selects the last published record, breaking ties by version', async () => {
    const legacy = 'medical-fna:client:' + clientId + ':';
    const current = 'medical-fna:client_' + clientId + '_';
    const newest = { ...draft, id: 'draft', createdAt: '2026-01-01' };
    kvStore.set(current + 'draft', newest);
    expect(await call('GET', latest)).toBeNull();
    const old = { clientId, status: 'published' };
    kvStore.set(legacy + 'old', old);
    const earlier = { ...old, version: 9, createdAt: '2024-01-01', publishedAt: '2024-02-01' };
    kvStore.set(legacy + 'historical', earlier);
    const lower = { ...old, version: 1, createdAt: '2025-01-01', publishedAt: '2025-03-01' };
    const higher = { ...lower, version: 2, createdAt: '2025-02-01' };
    kvStore.set(current + 'one', lower);
    kvStore.set(current + 'two', higher);
    expect(await call('GET', client)).toEqual([newest, higher, lower, earlier, old]);
    expect(await call('GET', latest)).toEqual(higher);
  });

  it('merges the answers, and saves adjustments apart from the results', async () => {
    const key = 'medical-fna:case';
    kvStore.set(key, draft);
    const patch = { existingTotalPremium: 2400, netMonthlyIncome: 20000 };
    const answered = await call('PUT', '/inputs/case', patch);
    expect(answered.inputs).toEqual({ ...draft.inputs, ...patch });
    await call('PUT', '/results/case', {}, 400);
    expect(kvStore.get(key)).toEqual(answered);
    const results = { recommendedPremium: 2200 };
    const adjustments = { notes: 'Review dependants' };
    await call('PUT', '/results/case', { results });
    await call('PUT', '/results/case', { adjustments });
    expect(kvStore.get(key)).toMatchObject({ results, calculations: results, adjustments });
  });

  it('refuses to publish an analysis nobody has calculated', async () => {
    const created = await call('POST', '/create', { clientId });
    const refused = await request(app, '/publish/' + created.id, { method: 'POST' });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatch(/not been calculated yet/);
    expect(kvStore.get('medical-fna:' + created.id)).toEqual(created);
    expect(snapshot).not.toHaveBeenCalled();
  });

  it.each([
    ['PUT', 'inputs', { netMonthlyIncome: 1 }],
    ['PUT', 'results', { results: { recommendedPremium: 1 } }],
  ])('refuses %s /%s once published, until it is unpublished', async (method, action, body) => {
    const { id } = await calculated();
    const published = await call('POST', '/publish/' + id);

    const refused = await request(app, `/${action}/${id}`, { method, body });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatch(/published.*Unpublish it first/);
    expect(kvStore.get('medical-fna:' + id)).toEqual(published);

    await call('POST', '/unpublish/' + id);
    await call(method, `/${action}/${id}`, body);
  });

  it.each([
    ['POST', 'unpublish'],
    ['PUT', 'draft'],
  ])('%s /%s takes the publication date off with the status', async (method, action) => {
    // The overview card prints "Published: <date>" whenever there is a date.
    const { id } = await calculated();
    expect((await call('POST', '/publish/' + id)).publishedAt).toBeTruthy();

    const withdrawn = await call(method, `/${action}/${id}`);
    expect(withdrawn.status).toBe('draft');
    expect(withdrawn).not.toHaveProperty('publishedAt');
    expect(withdrawn).not.toHaveProperty('publishedBy');
  });

  it('publishes despite a snapshot outage and excludes archived sessions from latest-published', async () => {
    snapshot.mockRejectedValueOnce(new Error('offline'));
    const created = await calculated();
    const published = await call('POST', '/publish/' + created.id);
    expect(await call('GET', latest)).toEqual(published);
    expect(snapshot).toHaveBeenCalledWith(clientId, 'medical-fna-publish');
    await call('PUT', '/archive/' + created.id);
    expect(await call('GET', latest)).toBeNull();
  });

  it.each(['inputs', 'results', 'archive', 'draft', 'unpublish'])(
    'blocks missing and unassigned sessions on %s',
    async (action) => {
      const method = action === 'unpublish' ? 'POST' : 'PUT';
      const path = '/' + action + '/case';
      await call(method, path, {}, 404);
      kvStore.set('medical-fna:case', draft);
      fnaAssignments.clear();
      await call(method, path, {}, 403);
      expect(kvStore.get('medical-fna:case')).toEqual(draft);
    },
  );
});
