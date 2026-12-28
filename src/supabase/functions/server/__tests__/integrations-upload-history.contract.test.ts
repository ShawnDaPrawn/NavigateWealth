/**
 * GET /integrations/history returns one product's upload history.
 *
 * History keys are `history:{providerId}:{categoryId}:{timestamp}:{id}`, and
 * one product's id can start another's (`retirement_post` and
 * `retirement_post_fixed`), so the route has to scan up to the separator or a
 * living annuity's history also holds the fixed annuity's uploads.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/integrations-upload-history.contract.test.ts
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
  getByPrefix: vi.fn(async (prefix: string) =>
    [...kvStore.entries()].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value),
  ),
}));

vi.mock('../stderr-logger.ts', () => ({
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

vi.mock('../auth-mw.ts', () => {
  const pass = async (_c: unknown, next: () => Promise<void>) => next();
  return { requireAuth: pass, requireAdmin: pass };
});

const { default: uploadRoutes } = await import('../integrations-upload-routes.ts');
const kv = await import('../kv_store.tsx');

async function history(categoryId: string): Promise<string[]> {
  const res = await uploadRoutes.request(`/history?providerId=p1&categoryId=${categoryId}`);
  expect(res.status).toBe(200);
  return ((await res.json()) as Array<{ id: string }>).map((entry) => entry.id);
}

beforeEach(() => {
  kvStore.clear();
  kvStore.set('history:p1:retirement_post:1:living', {
    id: 'living',
    uploadedAt: '2026-01-01T00:00:00.000Z',
  });
  kvStore.set('history:p1:retirement_post_fixed:2:fixed', {
    id: 'fixed',
    uploadedAt: '2026-03-01T00:00:00.000Z',
  });
});

describe('GET /history', () => {
  it('returns only the product asked for, not another whose id starts the same way', async () => {
    expect(await history('retirement_post')).toEqual(['living']);
    expect(await history('retirement_post_fixed')).toEqual(['fixed']);
  });

  it('says the history could not be read, rather than that nothing was uploaded', async () => {
    vi.mocked(kv.getByPrefix).mockRejectedValueOnce(new Error('store offline'));
    const res = await uploadRoutes.request('/history?providerId=p1&categoryId=retirement_post');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: expect.stringContaining('Please try again') });
  });

  it('needs to know which product', async () => {
    expect((await uploadRoutes.request('/history?providerId=p1')).status).toBe(400);
  });
});
