/** Reporting › Book insights, through the real route. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { authUsers } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => (key === 'SUPER_ADMIN_EMAILS' ? '' : `test-${key}`) },
  };
  return { authUsers: new Map<string, Record<string, unknown>>() };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) => {
        const user = authUsers.get(token);
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } };
      },
      admin: {
        listUsers: async () => ({ data: { users: [] }, error: null }),
        createUser: async () => ({ data: { user: null }, error: null }),
        inviteUserByEmail: async () => ({ data: { user: null }, error: null }),
        updateUserById: async () => ({ data: { user: null }, error: null }),
        deleteUser: async () => ({ data: null, error: null }),
      },
    },
    from: () => ({
      select: () => ({ data: [], error: null }),
      insert: async () => ({ error: null }),
    }),
  }),
}));
vi.mock('../email-service.ts', () => ({
  sendEmail: vi.fn(async () => ({ success: true })),
  createEmailTemplate: () => '<html></html>',
  getFooterSettings: vi.fn(async () => ({})),
}));

const book = vi.hoisted(() => ({
  getBookInsights: vi.fn(async (scope: string) => ({ scope, totals: { people: 3 } })),
}));
vi.mock('../book-insights-service.ts', () => book);

import app from '../reporting-routes.ts';

const asUser = (id: string, role: string, email = `${id}@example.co.za`) => {
  const token = `token-${id}`;
  authUsers.set(token, { id, email, app_metadata: { role }, user_metadata: {} });
  return `Bearer ${token}`;
};

const get = (path: string, auth?: string) =>
  app.request(path, { headers: auth ? { Authorization: auth } : {} });

beforeEach(() => {
  authUsers.clear();
  book.getBookInsights.mockClear();
});

describe('GET /book-insights', () => {
  it('reports the whole book by default', async () => {
    const res = await get('/book-insights', asUser('admin-1', 'admin'));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ scope: 'all', totals: { people: 3 } });
    expect(book.getBookInsights).toHaveBeenCalledWith('all');
  });

  it('narrows to clients or applicants when asked', async () => {
    await get('/book-insights?scope=clients', asUser('admin-1', 'admin'));
    await get('/book-insights?scope=applicants', asUser('admin-1', 'admin'));

    expect(book.getBookInsights.mock.calls.map(([scope]) => scope)).toEqual([
      'clients',
      'applicants',
    ]);
  });

  it('rejects a scope it does not know instead of guessing', async () => {
    const res = await get('/book-insights?scope=everyone', asUser('admin-1', 'admin'));

    expect(res.status).toBe(400);
    expect(book.getBookInsights).not.toHaveBeenCalled();
  });

  it('is for admins: the figures describe every client on the book', async () => {
    expect((await get('/book-insights')).status).toBe(401);
    expect((await get('/book-insights', asUser('client-1', 'client'))).status).toBe(403);
    expect((await get('/book-insights', asUser('adviser-1', 'adviser'))).status).toBe(403);
    expect(book.getBookInsights).not.toHaveBeenCalled();
  });
});
