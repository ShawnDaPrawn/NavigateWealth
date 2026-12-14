/** Real Hono admin middleware and SDK query builder, with a fake identity provider and HTTP transport. */
import { expect, vi } from 'vitest';

const { read } = vi.hoisted(() => {
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => (name === 'SUPER_ADMIN_EMAILS' ? '' : 'test') },
  });
  return { read: vi.fn() };
});
vi.mock('../../kv_store.tsx', async () => (await import('./contract-harness.ts')).makeKvMock());
vi.mock('../../stderr-logger.ts', async () =>
  (await import('./contract-harness.ts')).makeLoggerMock(),
);
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    auth: {
      getUser: async (role: string) => ({
        data: {
          user: {
            id: role,
            email: role + '@example.com',
            app_metadata: { role },
            user_metadata: {},
          },
        },
        error: null,
      }),
    },
    from: () => ({
      select: () => ({ data: [], error: null }),
      insert: async () => ({ error: null }),
    }),
  }),
}));
vi.mock('../../email-service.ts', () => ({
  sendEmail: vi.fn(async () => ({ success: true })),
  createEmailTemplate: () => '<html></html>',
  getFooterSettings: vi.fn(async () => ({})),
}));

// Let the SDK build real PostgREST requests. Only the HTTP transport is synthetic.
vi.mock('../../reporting-service-helpers.ts', async () => {
  const { createClient } =
    await vi.importActual<typeof import('@supabase/supabase-js')>('@supabase/supabase-js');
  const client = createClient('https://reports.invalid', 'test', {
    global: { fetch: read },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { getReportingSupabaseClient: () => client };
});
import app from '../../reporting-routes.ts';
import { ReportingService } from '../../reporting-service.ts';

export { read };
export const service = new ReportingService();
export const get = (path: string, role = 'admin') =>
  app.request(path, { headers: { Authorization: 'Bearer ' + role } });

// A response may contain one projected row and still describe thousands of matches.
export function result(count: number, rows: unknown[] = []) {
  return Response.json(rows, {
    headers: { 'Content-Range': (rows.length ? '0-' + (rows.length - 1) : '*') + '/' + count },
  });
}
type Reply = (q: URLSearchParams, method: string) => Response;
export function respondFor(prefix: string) {
  return function answer(reply: Reply) {
    read.mockImplementation(async (input: string, opts: RequestInit) => {
      const url = new URL(input);
      const q = url.searchParams;
      expect(url.pathname).toBe('/rest/v1/kv_store_91ed8379');
      expect(q.getAll('key').slice(0, 2)).toEqual(['gte.' + prefix, 'lt.' + prefix + '\uffff']);
      expect(new Headers(opts.headers).get('Prefer')).toContain('count=exact');
      if (opts.method === 'HEAD') expect(q.get('limit')).toBe('0');
      return reply(q, opts.method!);
    });
  };
}
