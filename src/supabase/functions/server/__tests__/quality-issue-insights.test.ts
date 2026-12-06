/**
 * Reads of the events table for the Issues list, and the route that serves
 * them.
 *
 * WHAT MATTERS HERE
 * 1. Only an admin can read the route.
 * 2. The database does the counting; nothing here loads events.
 * 3. An answer the database did not send in the expected shape becomes zeros,
 *    and a failed read is an error, not an empty answer that looks like "no
 *    events".
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/quality-issue-insights.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Context, Next } from 'hono';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://test.supabase.co' : 'test') },
  };
});

const rpc = vi.hoisted(() => vi.fn());
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: vi.fn(() => ({ rpc })),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', () => {
  const requireAdmin = async (c: Context, next: Next) => {
    if (c.req.header('x-test-role') !== 'admin') return c.json({ error: 'Forbidden' }, 403);
    c.set('user', { id: 'admin-1' });
    await next();
  };
  return { requireAdmin, requireAuth: requireAdmin };
});

const app = (await import('../quality-issues-routes.ts')).default;
const { loadIssueOverview } = await import('../quality-issue-insights.ts');

const asAdmin = { headers: { 'x-test-role': 'admin' } };

beforeEach(() => {
  rpc.mockReset();
});

describe('loadIssueOverview', () => {
  it('asks the database for the counts and reads its answer', async () => {
    rpc.mockResolvedValue({
      data: {
        'fp-1': { events24h: 3, events14d: 9, users: 2, daily: [1, 2], culprit: 'src/a.tsx:4' },
      },
      error: null,
    });

    const overview = await loadIssueOverview();

    expect(rpc).toHaveBeenCalledWith('quality_issue_overview', {});
    expect(overview['fp-1']).toMatchObject({
      events24h: 3,
      events14d: 9,
      users: 2,
      culprit: 'src/a.tsx:4',
    });
    // Always fourteen days, oldest first, so the list never draws a short chart.
    expect(overview['fp-1'].daily).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
  });

  it('fails loudly when the read fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'permission denied' } });
    await expect(loadIssueOverview()).rejects.toThrow(/quality_issue_overview failed/);
  });
});

describe('GET /overview', () => {
  it('is for admins only', async () => {
    const res = await app.request('/overview');
    expect(res.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('returns the overview', async () => {
    rpc.mockResolvedValue({ data: { 'fp-1': { events24h: 1, events14d: 1 } }, error: null });

    const res = await app.request('/overview', asAdmin);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { overview: Record<string, { events24h: number }> };
    expect(body.overview['fp-1'].events24h).toBe(1);
  });
});
