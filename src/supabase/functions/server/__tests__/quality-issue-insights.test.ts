/**
 * Reads of the events table for the Issues screen, and the routes that serve
 * them.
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
    for (const method of ['select', 'eq', 'in', 'not', 'or', 'order', 'limit', 'overlaps']) {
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
// Which issues are merged is a table of its own (quality-issue-merges.test.ts).
// Set per test here, so the queued results above are only ever event reads.
const merged = vi.hoisted(() => ({ map: {} as Record<string, string> }));
vi.mock('../quality-issue-merges.ts', () => ({
  loadIssueMergesOrNone: vi.fn(async () => merged.map),
  loadIssueMerges: vi.fn(async () => merged.map),
  mergeIssue: vi.fn(),
  unmergeIssue: vi.fn(),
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
const {
  EVENTS_PAGE_SIZE,
  cleanEventCursor,
  cleanFingerprint,
  listIssueEvents,
  loadIssueInsights,
  loadIssueOverview,
  searchIssueEvents,
} = await import('../quality-issue-insights.ts');

const asAdmin = { headers: { 'x-test-role': 'admin' } };

beforeEach(() => {
  rpc.mockReset();
  merged.map = {};
  table.state.calls.length = 0;
  table.state.results.length = 0;
});

const eventRow = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  occurred_at: `2026-12-06T10:00:${String(59 - (id % 60)).padStart(2, '0')}.000000+00:00`,
  source: 'runtime-client',
  kind: 'window-error',
  message: `Event ${id}`,
  user_id: null,
  request_ids: null,
  ...overrides,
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

describe('cleanEventCursor', () => {
  it('accepts a time as the database prints it with an event id, and nothing else', () => {
    expect(cleanEventCursor('2026-12-06T10:00:00.123456+00:00_42')).toBe(
      '2026-12-06T10:00:00.123456+00:00_42',
    );
    expect(cleanEventCursor('2026-12-06T10:00:00Z_7')).toBe('2026-12-06T10:00:00Z_7');
    expect(cleanEventCursor('2026-12-06T10:00:00Z')).toBeNull();
    expect(cleanEventCursor('2026-12-06_7')).toBeNull();
    expect(cleanEventCursor('2026-12-06T10:00:00Z_7),id.gt.0')).toBeNull();
    expect(cleanEventCursor('2026-12-06T10:00:00Z"_7')).toBeNull();
    expect(cleanEventCursor('')).toBeNull();
    expect(cleanEventCursor(undefined)).toBeNull();
  });
});

describe('listIssueEvents', () => {
  it('reads one bounded page of one issue, newest first', async () => {
    table.state.results.push({ data: [eventRow(2), eventRow(1)], error: null });

    const page = await listIssueEvents('fp-1');

    expect(table.state.calls).toHaveLength(1);
    expect(table.state.calls[0]).toEqual(
      expect.arrayContaining([
        ['in', 'fingerprint', ['fp-1']],
        ['order', 'occurred_at', { ascending: false }],
        ['order', 'id', { ascending: false }],
        ['limit', EVENTS_PAGE_SIZE + 1],
      ]),
    );
    expect(page.events.map((event) => event.id)).toEqual(['2', '1']);
    expect(page.nextBefore).toBeUndefined();
  });

  it('gives a cursor when there is an older page, and reads from it', async () => {
    const rows = Array.from({ length: EVENTS_PAGE_SIZE + 1 }, (_, index) => eventRow(100 - index));
    table.state.results.push({ data: rows, error: null });

    const page = await listIssueEvents('fp-1', '2026-12-06T11:00:00+00:00_500');

    // Older than the cursor, or at the same instant with a lower id.
    expect(table.state.calls[0]).toContainEqual([
      'or',
      'occurred_at.lt."2026-12-06T11:00:00+00:00",and(occurred_at.eq."2026-12-06T11:00:00+00:00",id.lt.500)',
    ]);
    expect(page.events).toHaveLength(EVENTS_PAGE_SIZE);
    const last = rows[EVENTS_PAGE_SIZE - 1];
    expect(page.nextBefore).toBe(`${last.occurred_at}_${last.id}`);
  });

  it('says whether the person was signed in, and never who', async () => {
    table.state.results.push({
      data: [eventRow(1, { user_id: '00000000-0000-4000-8000-000000000001' })],
      error: null,
    });

    const page = await listIssueEvents('fp-1');

    expect(page.events[0].signedIn).toBe(true);
    expect(JSON.stringify(page)).not.toContain('00000000-0000-4000-8000-000000000001');
  });

  it('links each event to the other issues on the same server request', async () => {
    table.state.results.push({
      data: [eventRow(2, { request_ids: ['req-aaaaaa'] }), eventRow(1)],
      error: null,
    });
    table.state.results.push({
      data: [
        {
          fingerprint: 'server:fp',
          source: 'runtime-server',
          message: 'relation does not exist',
          occurred_at: '2026-12-06T10:00:01+00:00',
          method: 'POST',
          path: '/notes',
          status_code: 500,
          culprit: 'src/supabase/functions/server/notes-routes.ts:88',
          request_ids: ['req-aaaaaa'],
        },
        {
          fingerprint: 'other:fp',
          source: 'runtime-server',
          message: 'unrelated',
          occurred_at: '2026-12-06T10:00:01+00:00',
          request_ids: ['req-zzzzzz'],
        },
      ],
      error: null,
    });

    const page = await listIssueEvents('fp-1');

    expect(table.state.calls[1]).toEqual(
      expect.arrayContaining([
        ['overlaps', 'request_ids', ['req-aaaaaa']],
        ['not', 'fingerprint', 'in', '("fp-1")'],
      ]),
    );
    expect(page.events[0].linked).toEqual([
      expect.objectContaining({
        fingerprint: 'server:fp',
        method: 'POST',
        path: '/notes',
        statusCode: 500,
      }),
    ]);
    expect(page.events[1].linked).toEqual([]);
  });

  it('reads the events of the issues merged into this one along with its own', async () => {
    merged.map = { 'fp-safari': 'fp-1', 'fp-firefox': 'fp-1', unrelated: 'fp-9' };
    table.state.results.push({
      data: [
        eventRow(2, { fingerprint: 'fp-safari', request_ids: ['req-aaaaaa'] }),
        eventRow(1, { request_ids: ['req-aaaaaa'] }),
      ],
      error: null,
    });
    table.state.results.push({
      data: [
        {
          id: 9,
          fingerprint: 'server:alias',
          source: 'runtime-server',
          message: 'boom',
          occurred_at: '2026-12-06T10:00:01+00:00',
          request_ids: ['req-aaaaaa'],
        },
      ],
      error: null,
    });
    // The server error on that request was itself merged into another issue.
    merged.map['server:alias'] = 'server:fp';

    const page = await listIssueEvents('fp-1');

    expect(table.state.calls[0]).toContainEqual([
      'in',
      'fingerprint',
      ['fp-1', 'fp-safari', 'fp-firefox'],
    ]);
    // Events of the merged issues are this issue's own, not "another issue".
    expect(table.state.calls[1]).toContainEqual([
      'not',
      'fingerprint',
      'in',
      '("fp-1","fp-safari","fp-firefox")',
    ]);
    expect(page.events).toHaveLength(2);
    // A link names the issue the other event is shown under.
    expect(page.events[0].linked.map((link) => link.fingerprint)).toEqual(['server:fp']);
  });

  it('keeps a fingerprint with a quote or a comma in it one value in the link filter', async () => {
    table.state.results.push({
      data: [eventRow(1, { request_ids: ['req-aaaaaa'] })],
      error: null,
    });
    table.state.results.push({ data: [], error: null });

    await listIssueEvents('runtime-client:say "hi", (x)\\y');

    expect(table.state.calls[1]).toContainEqual([
      'not',
      'fingerprint',
      'in',
      '("runtime-client:say \\"hi\\", (x)\\\\y")',
    ]);
  });

  it('does not link an event to the issue it is merged into', async () => {
    // Read before the merge was known to the link query: the row comes back
    // anyway and must not be shown as another issue.
    merged.map = { 'fp-safari': 'fp-1' };
    table.state.results.push({
      data: [eventRow(1, { request_ids: ['req-aaaaaa'] })],
      error: null,
    });
    table.state.results.push({
      data: [
        {
          id: 9,
          fingerprint: 'fp-safari',
          source: 'runtime-client',
          message: 'same fault',
          occurred_at: '2026-12-06T10:00:01+00:00',
          request_ids: ['req-aaaaaa'],
        },
      ],
      error: null,
    });

    const page = await listIssueEvents('fp-1');

    expect(page.events[0].linked).toEqual([]);
  });

  it('does not look for links when no event carries a request id', async () => {
    table.state.results.push({ data: [eventRow(1)], error: null });
    await listIssueEvents('fp-1');
    expect(table.state.calls).toHaveLength(1);
  });

  it('keeps the events when the link lookup fails', async () => {
    table.state.results.push({ data: [eventRow(1, { request_ids: ['req-aaaaaa'] })], error: null });
    table.state.results.push({ data: null, error: { message: 'timeout' } });

    const page = await listIssueEvents('fp-1');

    expect(page.events).toHaveLength(1);
    expect(page.events[0].linked).toEqual([]);
  });

  it('fails loudly when the events cannot be read', async () => {
    table.state.results.push({ data: null, error: { message: 'permission denied' } });
    await expect(listIssueEvents('fp-1')).rejects.toThrow(/Reading issue events failed/);
  });
});

describe('GET /events', () => {
  it('is for admins only', async () => {
    const res = await app.request('/events?fingerprint=fp-1');
    expect(res.status).toBe(403);
    expect(table.state.calls).toHaveLength(0);
  });

  it('needs a fingerprint', async () => {
    const res = await app.request('/events', asAdmin);
    expect(res.status).toBe(400);
  });

  it('returns a page, and ignores a cursor that is not a time', async () => {
    table.state.results.push({ data: [eventRow(1)], error: null });

    const res = await app.request('/events?fingerprint=fp-1&before=yesterday', asAdmin);

    expect(res.status).toBe(200);
    expect(table.state.calls[0].some(([method]) => method === 'or')).toBe(false);
    const body = (await res.json()) as { events: Array<{ id: string }> };
    expect(body.events.map((event) => event.id)).toEqual(['1']);
  });
});

describe('searchIssueEvents', () => {
  it('asks the database with the terms and a bound, and keys the answer by issue', async () => {
    rpc.mockResolvedValue({
      data: [
        { fingerprint: 'fp-a', events: 3, last_at: '2026-12-06T10:00:00+00:00' },
        { fingerprint: 'fp-b', events: 1, last_at: '2026-12-05T10:00:00+00:00' },
        { fingerprint: null, events: 9 },
      ],
      error: null,
    });

    expect(await searchIssueEvents(['safari', 'req-123'])).toEqual({
      matches: {
        'fp-a': { events: 3, lastAt: '2026-12-06T10:00:00+00:00' },
        'fp-b': { events: 1, lastAt: '2026-12-05T10:00:00+00:00' },
      },
      truncated: false,
    });
    // One more than can be named, so a search that was cut short is known.
    expect(rpc).toHaveBeenCalledWith('search_quality_issue_events', {
      p_terms: ['safari', 'req-123'],
      p_limit: 201,
    });
  });

  it('says so when more issues match than one search can name', async () => {
    const rows = Array.from({ length: 201 }, (_, index) => ({
      fingerprint: `fp-${index}`,
      events: 1,
      last_at: '2026-12-06T10:00:00+00:00',
    }));
    rpc.mockResolvedValue({ data: rows, error: null });

    const found = await searchIssueEvents(['safari']);

    expect(found.truncated).toBe(true);
    // The newest 200 are kept; the database sends them newest first.
    expect(Object.keys(found.matches)).toHaveLength(200);
    expect(found.matches['fp-0']).toBeTruthy();
    expect(found.matches['fp-199']).toBeTruthy();
    expect(found.matches['fp-200']).toBeUndefined();
  });

  it('is not cut short at exactly as many issues as a search can name', async () => {
    const rows = Array.from({ length: 200 }, (_, index) => ({
      fingerprint: `fp-${index}`,
      events: 1,
    }));
    rpc.mockResolvedValue({ data: rows, error: null });

    const found = await searchIssueEvents(['safari']);

    expect(found.truncated).toBe(false);
    expect(Object.keys(found.matches)).toHaveLength(200);
  });

  it('does not ask at all with nothing to search for', async () => {
    expect(await searchIssueEvents([])).toEqual({ matches: {}, truncated: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('fails loudly when the search fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'timeout' } });
    await expect(searchIssueEvents(['safari'])).rejects.toThrow(/timeout/);
  });
});

describe('POST /events/search', () => {
  const search = (body: unknown, headers: Record<string, string> = asAdmin.headers) =>
    app.request('/events/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it('is for admins only', async () => {
    const res = await search({ query: 'safari' }, {});
    expect(res.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('searches for the words of the query and says which it used', async () => {
    rpc.mockResolvedValue({ data: [{ fingerprint: 'fp-a', events: 2 }], error: null });

    const res = await search({ query: ' Safari on iOS ' });

    expect(await res.json()).toEqual({
      success: true,
      terms: ['safari', 'ios'],
      matches: { 'fp-a': { events: 2 } },
      truncated: false,
    });
    expect(rpc).toHaveBeenCalledWith('search_quality_issue_events', {
      p_terms: ['safari', 'ios'],
      p_limit: 201,
    });
  });

  it('tells the screen when the answer was cut short', async () => {
    rpc.mockResolvedValue({
      data: Array.from({ length: 201 }, (_, index) => ({ fingerprint: `fp-${index}`, events: 1 })),
      error: null,
    });

    const body = (await (await search({ query: 'safari' })).json()) as {
      truncated: boolean;
      matches: Record<string, unknown>;
    };

    expect(body.truncated).toBe(true);
    expect(Object.keys(body.matches)).toHaveLength(200);
  });

  it('answers with nothing, and asks nothing, for a body it cannot use', async () => {
    for (const body of ['not json', { query: 42 }, { query: 'a b' }, {}]) {
      const res = await search(body);
      expect(await res.json()).toEqual({
        success: true,
        terms: [],
        matches: {},
        truncated: false,
      });
    }
    expect(rpc).not.toHaveBeenCalled();
  });
});
