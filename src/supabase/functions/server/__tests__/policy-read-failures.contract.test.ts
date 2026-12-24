/** Defaults and empty lists returned for older screens cannot authorise a PDF. */
import { expect, it, vi } from 'vitest';
import { DEFAULT_TEST_USER } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAuth: makeRoleGate(['client'], 'AUTH'),
    requireAdmin: makeRoleGate(['admin'], 'ADMIN'),
  };
});
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({ createClient: vi.fn() }));
const kv = await import('../kv_store.tsx');
const { default: policies } = await import('../integrations-policy-routes.ts');
const { default: schemas } = await import('../integrations-schema-routes.ts');
const headers = { Authorization: 'Bearer test' };

it('distinguishes a policy lookup failure from a genuinely empty book', async () => {
  const url = '/policies?clientId=' + DEFAULT_TEST_USER;
  vi.mocked(kv.get).mockRejectedValueOnce(new Error('offline'));
  expect(await (await policies.request(url, { headers })).json()).toEqual({
    policies: [],
    lookupFailed: true,
  });
  expect(await (await policies.request(url, { headers })).json()).toEqual({ policies: [] });
});
it('flags missing custom field definitions and clears the flag after recovery', async () => {
  vi.mocked(kv.getByPrefix).mockRejectedValueOnce(new Error('offline'));
  const first = await schemas.request('/schemas/batch', { headers });
  expect(await first.json()).toMatchObject({ schemas: expect.any(Object), lookupFailed: true });
  const retry = await schemas.request('/schemas/batch', { headers });
  expect(await retry.json()).not.toHaveProperty('lookupFailed');
});
