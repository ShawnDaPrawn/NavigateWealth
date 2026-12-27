/** A refused session and a sign-in service that does not answer are two different answers. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'npm:hono';

const { getUser, log } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return {
    getUser: vi.fn(),
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() },
  };
});
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ auth: { getUser } }) }));
vi.mock('../stderr-logger.ts', () => ({ logger: log, createModuleLogger: () => log }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);

import { AuthError, getAuthContext, requireAuth } from '../auth-mw.ts';
import { authenticateUser, fnaErrorResponse } from '../fna-auth.ts';

const app = new Hono();
app.get('/guard', requireAuth, (c) => c.json({ ok: true }));
app.get('/context', async (c) => c.json({ userId: (await getAuthContext(c)).userId }));
app.get('/analysis', async (c) =>
  c.json({ userId: (await authenticateUser(c.req.header('Authorization'))).id }),
);
app.onError((error, c) =>
  error instanceof AuthError
    ? c.json({ error: error.message, code: error.code }, error.statusCode as 401)
    : fnaErrorResponse(c, error),
);
const ask = (path: string) => app.request(path, { headers: { Authorization: 'Bearer t' } });

beforeEach(() => vi.clearAllMocks());

describe.each(['/guard', '/context', '/analysis'])('%s', (path) => {
  it('asks for a new sign-in when the session is refused, and logs no error', async () => {
    getUser.mockResolvedValue({
      data: { user: null },
      error: { name: 'AuthApiError', status: 403, message: 'missing sub claim' },
    });
    expect((await ask(path)).status).toBe(401);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('asks to try again when the service does not answer, and logs the error', async () => {
    getUser.mockResolvedValue({
      data: { user: null },
      error: { name: 'AuthRetryableFetchError', status: 502, message: 'Bad Gateway' },
    });
    const res = await ask(path);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'AUTH_UNAVAILABLE' });
    expect(log.error).toHaveBeenCalledTimes(1);
  });
});
