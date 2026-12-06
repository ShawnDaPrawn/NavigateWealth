/**
 * Reads of the events table for the Issues screen, and the two routes that
 * serve them.
 *
 * WHAT MATTERS HERE
 * 1. Only an admin can read either route.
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
const { cleanFingerprint, loadIssueInsights, loadIssueOverview } =
  await import('../quality-issue-insights.ts');

const asAdmin = { headers: { 'x-test-role': 'admin' } };

beforeEach(() => {
  rpc.mockReset();
});

describe('cleanFingerprint', () => {
  it('accepts a fingerprint and refuses anything else', () => {
    expect(cleanFingerprint(' runtime-client:typeerror:x ')).toBe('runtime-client:typeerror:x');
    expect(cleanFingerprint('')).toBeNull();
    expect(cleanFingerprint('   ')).toBeNull();
    expect(cleanFingerprint(undefined)).toBeNull();
    expect(cleanFingerprint(42)).toBeNull();
    expect(cleanFingerprint('x'.repeat(241))).toBeNull();
  });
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

describe('loadIssueInsights', () => {
  it('passes the fingerprint and turns a strange answer into zeros', async () => {
    rpc.mockResolvedValue({ data: 'not an object', error: null });

    const insights = await loadIssueInsights('fp-1');

    expect(rpc).toHaveBeenCalledWith('quality_issue_insights', { p_fingerprint: 'fp-1' });
    expect(insights).toMatchObject({ total: 0, events24h: 0, hourly: [], daily: [] });
    expect(insights.breakdowns).toEqual({});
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

describe('GET /insights', () => {
  it('is for admins only', async () => {
    const res = await app.request('/insights?fingerprint=fp-1');
    expect(res.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('needs a fingerprint', async () => {
    const res = await app.request('/insights', asAdmin);
    expect(res.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('returns the insights for the fingerprint in the address', async () => {
    rpc.mockResolvedValue({
      data: {
        total: 4,
        events24h: 2,
        users: 1,
        daily: [{ t: '2026-12-06', n: 2 }],
        breakdowns: { browser: [{ value: 'Chrome', n: 4 }], nonsense: [{ value: 'x', n: 1 }] },
      },
      error: null,
    });

    const res = await app.request(
      `/insights?fingerprint=${encodeURIComponent('runtime-client:type error:/admin')}`,
      asAdmin,
    );

    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('quality_issue_insights', {
      p_fingerprint: 'runtime-client:type error:/admin',
    });
    const body = (await res.json()) as { insights: Record<string, unknown> };
    expect(body.insights).toMatchObject({
      total: 4,
      events24h: 2,
      users: 1,
      daily: [{ t: '2026-12-06', n: 2 }],
      breakdowns: { browser: [{ value: 'Chrome', n: 4 }] },
    });
  });
});
