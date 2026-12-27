/**
 * What a change to one policy leaves behind: the client's totals, which the
 * profile and needs analyses read, and the values the change was not about.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as kv from '../kv_store.tsx';
import { kvStore, request } from './helpers/contract-harness.ts';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => 'test' } }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  const gate = makeRoleGate(['admin'], 'FORBIDDEN_ADMIN');
  return { requireAuth: gate, requireAdmin: gate };
});

import app from '../integrations-policy-routes.ts';

const TOTALS = 'user_profile:c1:client_keys';
const risk = (id: string, cover: number, over = {}) => ({
  id,
  clientId: 'c1',
  categoryId: 'risk_planning',
  data: { rp_2: cover, rp_6: 500 },
  createdAt: '2020-01-01T00:00:00.000Z',
  ...over,
});
const post = (path: string, body: unknown) => request(app, path, { method: 'POST', body });

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  kvStore.set('policies:client:c1', [risk('p1', 2_000_000), risk('p2', 1_000_000)]);
});

describe("a client's totals", () => {
  it('no longer count a policy that was deleted', async () => {
    await post('/recalculate-totals', { clientId: 'c1' });
    expect(kvStore.get(TOTALS)).toMatchObject({ risk_life_cover_total: 3_000_000 });

    const response = await request(app, '/policies?id=p1&clientId=c1', { method: 'DELETE' });

    expect(response.status).toBe(200);
    expect(kvStore.get(TOTALS)).toMatchObject({
      risk_life_cover_total: 1_000_000,
      risk_total_premium: 500,
    });
  });

  it('are not reported as recalculated when they could not be saved', async () => {
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('store offline'));
    const response = await post('/recalculate-totals', { clientId: 'c1' });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'The totals could not be recalculated. The old totals are still shown. Try again.',
    });
  });
});

describe('editing a policy', () => {
  const edit = (body: object) =>
    request(app, '/policies', { method: 'PUT', body: { id: 'p1', clientId: 'c1', ...body } });
  const stored = () => (kvStore.get('policies:client:c1') as Array<{ data: object }>)[0].data;

  it('keeps what a provider update wrote after the form was opened', async () => {
    // Opened on cover 2 000 000 and premium 500. An import then raised the cover.
    kvStore.set('policies:client:c1', [
      risk('p1', 2_400_000, { data: { rp_2: 2_400_000, rp_6: 500, note: 'x' } }),
    ]);
    const opened = { rp_2: 2_000_000, rp_6: 500, note: 'x' };

    const response = await edit({
      data: { rp_2: opened.rp_2, rp_6: 650 },
      changedFields: ['rp_6', 'note'],
    });

    expect(response.status).toBe(200);
    expect(stored()).toEqual({ rp_2: 2_400_000, rp_6: 650 });
  });

  it('still saves everything a form sends that does not name its changes', async () => {
    await edit({ data: { rp_2: 1, rp_6: 2 } });
    expect(stored()).toEqual({ rp_2: 1, rp_6: 2 });
  });
});
