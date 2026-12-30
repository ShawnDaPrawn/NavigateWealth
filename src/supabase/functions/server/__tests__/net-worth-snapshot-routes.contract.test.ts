// Exercise the real routes, authorization and snapshot service. Only the Supabase
// user lookup and KV persistence use in-memory data.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { resetFnaHarness, seedFnaUser } from './helpers/fna-routes-harness.ts';
import * as kv from '../kv_store.tsx';
import app from '../net-worth-snapshot-routes.ts';
import { NetWorthSnapshotService } from '../net-worth-snapshot-service.ts';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => 'test' } }));
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeFnaSupabaseMock(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const now = '2026-03-01T00:15:00.000Z';
const today = 'net_worth_snapshot:a:2026-03-01';
const yesterday = 'net_worth_snapshot:a:2026-02-28';
const batch = '/maintenance/batch-snapshot';
const totals = { totalAssets: 900, totalLiabilities: 1050 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(now));
  kvStore.clear();
  resetFnaHarness();
  seedFnaUser('t', { id: 'staff', role: 'admin' });
});

afterEach(() => vi.useRealTimers());

describe('net worth history', () => {
  it.each([
    ['GET', '/a'],
    ['POST', '/a'],
    ['DELETE', '/a/2026-03-01'],
    ['POST', '/maintenance/auto-snapshot/a'],
    ['POST', batch],
  ])(
    'restricts %s %s to admins before reading or changing financial data',
    async (method, path) => {
      seedFnaUser('t', { id: 'a', role: 'client' });
      const body = method === 'POST' ? { ...totals, dryRun: false } : undefined;
      const anonymous = await request(app, path, { method, body, auth: false });
      expect(anonymous.status).toBe(401);
      const client = await request(app, path, { method, body });
      expect(client.status).toBe(403);
      expect(await client.json()).toMatchObject({ code: 'FORBIDDEN_ADMIN' });
      expect(kv.getByPrefix).not.toHaveBeenCalled();
      expect(kv.get).not.toHaveBeenCalledWith('user_profile:a:personal_info');
      expect(kv.set).not.toHaveBeenCalled();
      expect(kv.del).not.toHaveBeenCalled();
    },
  );

  it('updates one entry per UTC day, keeps older balances and isolates similar client IDs', async () => {
    const service = new NetWorthSnapshotService();
    expect(await service.getLatestSnapshot('a')).toBeNull();
    const first = await request(app, '/a', { method: 'POST', body: totals });
    expect(first.status).toBe(200);
    expect(kvStore.get(today)).toMatchObject({
      ...totals,
      date: '2026-03-01',
      createdAt: now,
      netWorth: -150,
      monthlyPremiums: 0,
      policyCount: 0,
    });
    const older = { date: '2026-02-28', netWorth: 200 };
    kvStore.set(yesterday, older);
    kvStore.set('net_worth_snapshot:ab:2026-03-01', { date: '2026-03-01', netWorth: 999 });
    kvStore.set('net_worth_snapshot:a:incomplete', { netWorth: 77 });
    const update = await request(app, '/a', {
      method: 'POST',
      body: { ...totals, totalAssets: 1350, policyCount: 2, monthlyPremiums: 100 },
    });
    expect(update.status).toBe(200);
    const history = await request(app, '/a');
    expect(await history.json()).toEqual({
      success: true,
      count: 2,
      snapshots: [
        older,
        expect.objectContaining({
          date: '2026-03-01',
          netWorth: 300,
          policyCount: 2,
          monthlyPremiums: 100,
        }),
      ],
    });
    expect(await service.getLatestSnapshot('a')).toEqual(kvStore.get(today));
  });

  it.each([
    { totalAssets: '900', totalLiabilities: 100 },
    { totalAssets: 900, totalLiabilities: null },
    { totalAssets: 900 },
  ])('rejects invalid totals without overwriting a saved snapshot (%j)', async (body) => {
    kvStore.set(today, { netWorth: 50 });
    const response = await request(app, '/a', { method: 'POST', body });
    expect(response.status).toBe(400);
    expect(kvStore.get(today)).toEqual({ netWorth: 50 });
    expect(kv.set).not.toHaveBeenCalled();
  });

  it('rejects malformed dates and deletes only the chosen day for this client', async () => {
    const other = 'net_worth_snapshot:b:2026-03-01';
    for (const key of [yesterday, today, other]) kvStore.set(key, { netWorth: 1 });
    const invalid = await request(app, '/a/2026-3-1', { method: 'DELETE' });
    expect(invalid.status).toBe(400);
    expect(kv.del).not.toHaveBeenCalled();
    const response = await request(app, '/a/2026-03-01', { method: 'DELETE' });
    expect(await response.json()).toEqual({ success: true, deleted: '2026-03-01' });
    expect([...kvStore.keys()]).toEqual([yesterday, other]);
  });
});

describe('automatic net worth snapshots', () => {
  it('separates portfolio values and recurring premiums from assets and liabilities', async () => {
    kvStore.set('user_profile:a:personal_info', {
      assets: [{ type: 'Home', value: '1500' }, { value: 250 }, { value: 'unknown' }],
      liabilities: [
        { type: 'Loan', outstandingBalance: '600' },
        { outstandingBalance: 30 },
        { outstandingBalance: 0 },
      ],
    });
    // As a policy is stored: its values are under its product's field ids.
    const retirement = { categoryId: 'retirement_pre' };
    kvStore.set('policies:client:a', [
      { ...retirement, data: { ret_pre_3: '100', ret_pre_6: '45' } },
      { categoryId: 'investments_voluntary', data: { inv_vol_3: 120, inv_vol_6: '30' } },
      { categoryId: 'risk_planning', data: { rp_2: 500, rp_6: 5 } },
      { ...retirement, archived: true, data: { ret_pre_3: 900, ret_pre_6: 70 } },
    ]);
    const response = await request(app, '/maintenance/auto-snapshot/a', { method: 'POST' });
    expect(response.status).toBe(200);
    const snapshot = {
      date: '2026-03-01',
      createdAt: now,
      createdBy: 'auto:manual-trigger',
      totalAssets: 1750,
      totalLiabilities: 630,
      netWorth: 1120,
      assetBreakdown: [
        { type: 'Home', value: 1500 },
        { type: 'Other', value: 250 },
      ],
      liabilityBreakdown: [
        { type: 'Loan', balance: 600 },
        { type: 'Other', balance: 30 },
      ],
      policyCount: 3,
      monthlyPremiums: 80,
      retirementValue: 100,
      investmentValue: 120,
    };
    expect(await response.json()).toEqual({ success: true, snapshot });
    expect(kvStore.get(today)).toEqual(snapshot);
  });

  it('returns 404 for a missing profile without creating a zero balance', async () => {
    const response = await request(app, '/maintenance/auto-snapshot/a', { method: 'POST' });
    expect(response.status).toBe(404);
    expect(kv.set).not.toHaveBeenCalled();
  });

  it('tells a snapshot that failed from a client without a profile', async () => {
    const service = new NetWorthSnapshotService();
    await expect(service.autoSnapshotFromKV('a', 'manual-trigger')).resolves.toBeNull();
    kvStore.set('user_profile:a:personal_info', {});
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('store offline'));
    await expect(service.autoSnapshotFromKV('a', 'manual-trigger')).rejects.toThrow(
      'store offline',
    );
    expect(kvStore.has(today)).toBe(false);
  });

  it('previews by default, then writes only active clients with profiles on explicit confirmation', async () => {
    kvStore.set('security:a', { id: 'a' });
    kvStore.set('security:b', { id: 'b' });
    kvStore.set('security:c', { id: 'c', suspended: true });
    kvStore.set('security:d', { id: 'd', deleted: true });
    kvStore.set('user_profile:a:personal_info', {
      assets: [{ value: 900 }],
      liabilities: [{ outstandingBalance: '1050' }],
    });
    kvStore.set('user_profile:c:personal_info', {});
    kvStore.set('user_profile:d:personal_info', {});
    const counts = { totalActiveClients: 2, snapshotted: 1, skipped: 1, errored: 0 };
    const preview = await request(app, batch, { method: 'POST' });
    expect(await preview.json()).toMatchObject({
      ...counts,
      dryRun: true,
      results: [
        { clientId: 'a', status: 'would-snapshot', netWorth: -150 },
        { clientId: 'b', status: 'skipped-no-profile' },
      ],
    });
    expect(kv.set).not.toHaveBeenCalled();
    const confirmed = await request(app, batch, { method: 'POST', body: { dryRun: false } });
    expect(await confirmed.json()).toMatchObject({
      ...counts,
      dryRun: false,
      results: [
        { clientId: 'a', status: 'snapshotted', netWorth: -150 },
        { clientId: 'b', status: 'skipped-no-profile' },
      ],
    });
    expect(kv.set).toHaveBeenCalledOnce();
    expect(kvStore.get(today)).toMatchObject({
      netWorth: -150,
      createdBy: 'auto:batch-maintenance',
    });
  });
});
