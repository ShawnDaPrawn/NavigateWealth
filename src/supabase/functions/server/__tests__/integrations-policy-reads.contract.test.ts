/**
 * What the policy reads answer when the store cannot be read.
 *
 * An empty list is an answer: "this client holds nothing". The client's record,
 * the calendar and the client's own pages show it as one, so a read that failed
 * has to say that it failed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => 'test' } }));
const scan = vi.hoisted(() => vi.fn());
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ from: () => ({ select: () => ({ like: scan }) }) }),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAuth: makeRoleGate(['client', 'admin'], 'AUTH'),
    requireAdmin: makeRoleGate(['admin'], 'FORBIDDEN_ADMIN'),
  };
});

import * as kv from '../kv_store.tsx';
import app from '../integrations-policy-routes.ts';
import { kvStore, request } from './helpers/contract-harness.ts';

beforeEach(() => {
  kvStore.clear();
  scan.mockReset().mockResolvedValue({ data: [], error: null });
});

describe('a policy read that fails', () => {
  it('is an error on the client record, not a client without policies', async () => {
    vi.mocked(kv.get).mockRejectedValueOnce(new Error('store offline'));
    const response = await request(app, '/policies?clientId=c1', { as: 'admin' });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'The policies could not be loaded. Try again in a moment.',
    });
  });

  it('is an error on the calendar, not a year without renewals', async () => {
    scan.mockResolvedValue({ data: null, error: { message: 'store offline' } });
    const response = await request(app, '/policy-renewals', { as: 'admin' });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'The policy renewals could not be loaded. Try again in a moment.',
    });
  });

  it('still answers with an empty list for a client who holds nothing', async () => {
    const response = await request(app, '/policies?clientId=c1', { as: 'admin' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ policies: [] });
  });
});
