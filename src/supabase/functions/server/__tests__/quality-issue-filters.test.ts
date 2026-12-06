/**
 * Inbound filters: the rules an admin sets to drop browser reports, their
 * three routes, and the check the ingest routes run.
 *
 * WHAT MATTERS HERE
 * 1. Only an admin can read or change the rules.
 * 2. A report that matches a rule is not stored, and the drop is counted.
 * 3. The check fails open: if the rules cannot be read, the report is kept.
 * 4. A rule too short to mean anything is refused, so no rule drops everything.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/quality-issue-filters.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Context, Next } from 'hono';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://test.supabase.co' : 'test') },
  };
});

const rpc = vi.hoisted(() => vi.fn());
// Table reads go through a query builder. This one records each call and
// answers with the next queued result when awaited.
const table = vi.hoisted(() => {
  const state = {
    calls: [] as Array<Array<[string, ...unknown[]]>>,
    results: [] as Array<{ data: unknown; error: { message: string } | null }>,
  };
  function from() {
    const steps: Array<[string, ...unknown[]]> = [];
    state.calls.push(steps);
    const builder: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'order', 'limit', 'insert', 'delete']) {
      builder[method] = (...args: unknown[]) => {
        steps.push([method, ...args]);
        return builder;
      };
    }
    builder.then = (resolve: (value: unknown) => unknown) =>
      resolve(state.results.shift() ?? { data: [], error: null });
    return builder;
  }
  return { state, from };
});
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: vi.fn(() => ({ rpc, from: table.from })),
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
const { dropIfFiltered, resetInboundFilterCache } = await import('../quality-issue-filters.ts');

const asAdmin = { headers: { 'x-test-role': 'admin' } };
const ID = '11111111-1111-4111-8111-111111111111';

const row = (overrides: Record<string, unknown> = {}) => ({
  id: ID,
  field: 'message',
  value: 'Widget bridge',
  note: null,
  created_at: '2026-12-06T10:00:00+00:00',
  dropped: 3,
  last_dropped_at: null,
  ...overrides,
});

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: null, error: null });
  table.state.calls.length = 0;
  table.state.results.length = 0;
  resetInboundFilterCache();
});

describe('GET /filters', () => {
  it('is for admins only', async () => {
    const res = await app.request('/filters');
    expect(res.status).toBe(403);
    expect(table.state.calls).toHaveLength(0);
  });

  it('lists the rules without saying who added them', async () => {
    table.state.results.push({ data: [row({ created_by: 'someone' })], error: null });

    const res = await app.request('/filters', asAdmin);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { filters: Array<Record<string, unknown>> };
    expect(body.filters).toEqual([
      {
        id: ID,
        field: 'message',
        value: 'Widget bridge',
        createdAt: '2026-12-06T10:00:00+00:00',
        dropped: 3,
      },
    ]);
  });
});

describe('GET /filters past the cap', () => {
  it('lists every rule there is, so none is applied without being shown', async () => {
    table.state.results.push({
      data: Array.from({ length: 26 }, (_, index) =>
        row({
          id: `22222222-2222-4222-8222-${String(index).padStart(12, '0')}`,
          value: `Some text ${index}`,
        }),
      ),
      error: null,
    });

    const res = await app.request('/filters', asAdmin);
    const body = (await res.json()) as { filters: unknown[] };

    expect(body.filters).toHaveLength(26);
  });
});

describe('POST /filters', () => {
  const post = (payload: unknown, headers: Record<string, string> = asAdmin.headers) =>
    app.request('/filters', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

  it('is for admins only', async () => {
    const res = await post({ field: 'message', value: 'Widget bridge' }, {});
    expect(res.status).toBe(403);
  });

  it('refuses a rule that would match nearly everything, or names no field', async () => {
    for (const payload of [
      { field: 'message', value: 'err' },
      { field: 'message', value: '   a   ' },
      { field: 'stack', value: 'Widget bridge' },
      { value: 'Widget bridge' },
      null,
    ]) {
      const res = await post(payload);
      expect(res.status).toBe(400);
    }
    expect(table.state.calls).toHaveLength(0);
  });

  it('stores the rule with the admin who added it', async () => {
    table.state.results.push({ data: [], error: null }); // the list, for the cap
    table.state.results.push({ data: [row({ dropped: 0 })], error: null }); // the insert

    const res = await post({ field: 'message', value: '  Widget bridge ', note: 'Chrome' });

    expect(res.status).toBe(200);
    expect(table.state.calls[1]).toContainEqual([
      'insert',
      { field: 'message', value: 'Widget bridge', note: 'Chrome', created_by: 'admin-1' },
    ]);
    const body = (await res.json()) as { filter: { id: string } };
    expect(body.filter.id).toBe(ID);
  });

  it('says so when the rule exists already', async () => {
    table.state.results.push({ data: [], error: null });
    table.state.results.push({ data: null, error: { message: 'duplicate key', code: '23505' } });

    const res = await post({ field: 'message', value: 'Widget bridge' });

    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe('That filter already exists.');
  });

  it('refuses a rule past the cap', async () => {
    table.state.results.push({
      data: Array.from({ length: 25 }, (_, index) =>
        row({ id: `${ID.slice(0, -2)}${String(index).padStart(2, '0')}`, value: `noise ${index}` }),
      ),
      error: null,
    });

    const res = await post({ field: 'message', value: 'Widget bridge' });

    expect(res.status).toBe(409);
    expect(table.state.calls).toHaveLength(1);
  });
});

describe('DELETE /filters/:id', () => {
  it('is for admins only', async () => {
    const res = await app.request(`/filters/${ID}`, { method: 'DELETE' });
    expect(res.status).toBe(403);
  });

  it('removes one rule by its id, and nothing for an id that is not one', async () => {
    const bad = await app.request('/filters/everything', { method: 'DELETE', ...asAdmin });
    expect(bad.status).toBe(400);
    expect(table.state.calls).toHaveLength(0);

    const res = await app.request(`/filters/${ID}`, { method: 'DELETE', ...asAdmin });
    expect(res.status).toBe(200);
    expect(table.state.calls[0]).toEqual([['delete'], ['eq', 'id', ID]]);
  });
});

describe('dropIfFiltered', () => {
  const report = {
    message: 'Widget bridge is not available on this page.',
    href: 'https://www.navigatewealth.co/admin?module=calendar',
    userAgent: 'Mozilla/5.0 Chrome/126',
  };

  it('drops a matching report and counts it on the rule', async () => {
    table.state.results.push({ data: [row()], error: null });

    expect(await dropIfFiltered(report)).toBe(true);
    expect(rpc).toHaveBeenCalledWith('record_quality_issue_filter_drop', { p_id: ID });
  });

  it('applies every rule there is, even one more than the cap', async () => {
    // The cap is checked before a rule is added, not with it, so two admins
    // adding at once can leave 26. The oldest must go on filtering.
    const others = Array.from({ length: 25 }, (_, index) =>
      row({
        id: `22222222-2222-4222-8222-${String(index).padStart(12, '0')}`,
        value: `Some other text ${index}`,
      }),
    );
    table.state.results.push({ data: [...others, row()], error: null });

    expect(await dropIfFiltered(report)).toBe(true);
    const limit = table.state.calls[0].find(([method]) => method === 'limit');
    expect(Number(limit?.[1])).toBeGreaterThan(25);
  });

  it('keeps a report no rule matches', async () => {
    table.state.results.push({ data: [row({ value: 'something else entirely' })], error: null });

    expect(await dropIfFiltered(report)).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('reads the rules once for a run of reports', async () => {
    table.state.results.push({ data: [row()], error: null });

    await dropIfFiltered(report);
    await dropIfFiltered(report);

    expect(table.state.calls).toHaveLength(1);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('keeps the report when the rules cannot be read', async () => {
    table.state.results.push({ data: null, error: { message: 'timeout' } });
    expect(await dropIfFiltered(report)).toBe(false);
  });

  it('does not ask a table that is down again for every report', async () => {
    table.state.results.push({ data: null, error: { message: 'timeout' } });

    expect(await dropIfFiltered(report)).toBe(false);
    expect(await dropIfFiltered(report)).toBe(false);

    expect(table.state.calls).toHaveLength(1);
  });

  it('goes on applying the rules it last read when the table stops answering', async () => {
    vi.useFakeTimers();
    try {
      table.state.results.push({ data: [row()], error: null });
      expect(await dropIfFiltered(report)).toBe(true);

      // A minute on, the rules are read again and the read fails.
      vi.advanceTimersByTime(61 * 1000);
      table.state.results.push({ data: null, error: { message: 'timeout' } });
      expect(await dropIfFiltered(report)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('still drops the report when the count fails', async () => {
    table.state.results.push({ data: [row()], error: null });
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await dropIfFiltered(report)).toBe(true);
  });
});

describe('the ingest routes', () => {
  const send = (path: string, headers: Record<string, string>) =>
    app.request(path, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'window-error',
        message: 'Widget bridge is not available on this page.',
        href: 'https://www.navigatewealth.co/admin',
        userAgent: 'Mozilla/5.0 Chrome/126',
        reporterVersion: 99,
      }),
    });

  it('drop a filtered report from a signed-in browser, and say so', async () => {
    table.state.results.push({ data: [row()], error: null });

    const res = await send('/runtime-client', asAdmin.headers);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, dropped: 'filter' });
    expect(rpc).toHaveBeenCalledWith('record_quality_issue_filter_drop', { p_id: ID });
  });

  it('drop a filtered report from a signed-out browser, and say nothing', async () => {
    table.state.results.push({ data: [row()], error: null });

    const res = await send('/runtime-client/public', {});

    expect(res.status).toBe(204);
    expect(rpc).toHaveBeenCalledWith('record_quality_issue_filter_drop', { p_id: ID });
  });
});
