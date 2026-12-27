/** GET /integrations/dashboard-stats: the policy figures on the admin dashboard. */
import type { Context, Next } from 'hono';
import { beforeEach, expect, it, vi } from 'vitest';

vi.stubGlobal('Deno', { env: { get: () => 'test' } });
const read = vi.hoisted(() => vi.fn());
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    from: () => ({
      select: () => ({ like: (_column: string, pattern: string) => read(pattern) }),
    }),
  }),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', () => {
  const pass = (_c: Context, next: Next) => next();
  return { requireAuth: pass, requireAdmin: pass };
});
const app = (await import('../integrations-policy-routes.ts')).default;

beforeEach(() => void read.mockReset().mockResolvedValue({ data: [], error: null }));

it('leaves archived policies out, as the client record does', async () => {
  const createdAt = new Date().toISOString();
  const policies = [
    { id: 'p1', createdAt },
    { id: 'p2', createdAt, archived: true },
    { id: 'p3', createdAt, archived: false },
  ];
  read.mockImplementation(async (pattern: string) => ({
    data: pattern === 'policies:client:%' ? [{ value: policies }] : [],
    error: null,
  }));
  const body = await (await app.request('/dashboard-stats')).json();
  expect(body).toMatchObject({ activePolicies: 2, newPoliciesCount: 2 });
});

it('answers with an error when the policies cannot be read, not with zeros', async () => {
  read.mockResolvedValue({ data: null, error: { message: 'timeout' } });
  expect((await app.request('/dashboard-stats')).status).toBe(500);
});
