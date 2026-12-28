/**
 * The `funds` function's app: who it answers, who may change the library, and
 * what each library route does.
 *
 * Run: npx vitest run src/supabase/functions/funds
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { MiddlewareHandler } from 'hono';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

vi.mock('../../server/stderr-logger.ts', () => {
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() };
  return { logger: quiet, createModuleLogger: () => quiet };
});

vi.mock('../../server/quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(async () => undefined),
  readErrorBody: vi.fn(async (response: Response) => response.text()),
}));

vi.mock('../../server/kv_store.tsx', () => ({ get: vi.fn(async () => null) }));

import { createFundsApp, FUNDS_VERSION } from '../app';
import {
  CHECK_NOTE_MAX,
  createSupabaseFundStore,
  fundFromRow,
  rowFromInput,
  searchTerm,
  type FundRow,
} from '../fund-store';
import { LIBRARY_LIST_LIMIT } from '../library-routes';
import { createFakeFundStore } from './fakes';

const signedInAs =
  (userId: string): MiddlewareHandler =>
  async (c, next) => {
    c.set('userId', userId);
    c.set('user', { id: userId });
    await next();
  };

const refuseNonAdmin: MiddlewareHandler = async (c) =>
  c.json({ error: 'Admin access required', code: 'FORBIDDEN_ADMIN' }, 403);
const allowAdmin: MiddlewareHandler = async (_c, next) => next();

const BALANCED = {
  name: 'Allan Gray Balanced',
  manager: 'Allan Gray',
  asisaCategory: 'SA Multi-Asset High Equity',
  isin: null,
  shareClass: null,
  currency: 'ZAR',
  inceptionDate: null,
  mix: { equity: 62, bonds: 18, property: 3, cash: 9, other: 8 },
  offshore: 29,
  annualCost: 1.42,
  factSheetDate: '2026-09-30',
  factSheetUrl: 'https://www.allangray.co.za/fact-sheets/balanced.pdf',
  returns: { y1: 14.2, y3: 11.8, y5: 9.6, y10: null, si: null },
};

function build(options: { admin?: boolean } = {}) {
  const fake = createFakeFundStore();
  const app = createFundsApp({
    guard: signedInAs('admin-1'),
    adminGuard: options.admin === false ? refuseNonAdmin : allowAdmin,
    store: () => fake.store,
  });
  return { app, ...fake };
}

function send(app: ReturnType<typeof build>['app'], method: string, path: string, body?: unknown) {
  return app.request(`/funds${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('the shell', () => {
  it('answers the health probe without a session', async () => {
    const app = createFundsApp({ guard: async (c) => c.json({ code: 'AUTH_REQUIRED' }, 401) });
    const response = await app.request('/funds/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'healthy',
      service: 'funds',
      version: FUNDS_VERSION,
    });
  });

  it('refuses the library to a caller the guard refuses', async () => {
    const app = createFundsApp({ guard: async (c) => c.json({ code: 'AUTH_REQUIRED' }, 401) });
    expect((await app.request('/funds/library')).status).toBe(401);
    expect((await send(app, 'POST', '/library', BALANCED)).status).toBe(401);
  });
});

describe('reading the library', () => {
  it('lists funds by name and leaves archived funds out', async () => {
    const { app } = build();
    await send(app, 'POST', '/library', { ...BALANCED, name: 'Coronation Balanced Plus' });
    await send(app, 'POST', '/library', BALANCED);
    const third = await (
      await send(app, 'POST', '/library', { ...BALANCED, name: 'Old Fund' })
    ).json();
    await send(app, 'PUT', `/library/${third.fund.id}`, {
      ...BALANCED,
      name: 'Old Fund',
      archived: true,
    });

    const list = await (await app.request('/funds/library')).json();
    expect(list.funds.map((f: { name: string }) => f.name)).toEqual([
      'Allan Gray Balanced',
      'Coronation Balanced Plus',
    ]);
    expect(list.truncated).toBe(false);

    const all = await (await app.request('/funds/library?archived=1')).json();
    expect(all.funds).toHaveLength(3);
  });

  it('searches name, manager and category', async () => {
    const { app } = build();
    await send(app, 'POST', '/library', BALANCED);
    await send(app, 'POST', '/library', {
      ...BALANCED,
      name: 'Satrix Top 40',
      manager: 'Satrix',
      asisaCategory: 'SA Equity General',
    });
    const byManager = await (await app.request('/funds/library?q=satrix')).json();
    expect(byManager.funds.map((f: { name: string }) => f.name)).toEqual(['Satrix Top 40']);
    const byCategory = await (await app.request('/funds/library?q=high%20equity')).json();
    expect(byCategory.funds.map((f: { name: string }) => f.name)).toEqual(['Allan Gray Balanced']);
  });

  it('says when there are more funds than it returns', async () => {
    const { app, store } = build();
    for (let i = 0; i <= LIBRARY_LIST_LIMIT; i += 1) {
      await store.create({ ...BALANCED, name: `Fund ${String(i).padStart(4, '0')}` }, 'admin-1');
    }
    const list = await (await app.request('/funds/library')).json();
    expect(list.funds).toHaveLength(LIBRARY_LIST_LIMIT);
    expect(list.truncated).toBe(true);
    const next = await app.request(`/funds/library?offset=${LIBRARY_LIST_LIMIT}`);
    const rest = await next.json();
    expect(rest.funds.map((f: { name: string }) => f.name)).toEqual(['Fund 0500']);
    expect(rest.truncated).toBe(false);
    expect((await app.request('/funds/library?offset=-1')).status).toBe(400);
  });
});

describe('reading funds by id', () => {
  it('returns the funds asked for, archived ones included', async () => {
    const { app } = build();
    const added = await (await send(app, 'POST', '/library', BALANCED)).json();
    const other = await (
      await send(app, 'POST', '/library', { ...BALANCED, name: 'Satrix Top 40' })
    ).json();
    await send(app, 'PUT', `/library/${other.fund.id}`, {
      ...BALANCED,
      name: 'Satrix Top 40',
      archived: true,
    });
    const response = await app.request(
      `/funds/library?ids=${added.fund.id},${other.fund.id},00000000-0000-4000-8000-000000000099`,
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.funds.map((f: { name: string }) => f.name).sort()).toEqual([
      'Allan Gray Balanced',
      'Satrix Top 40',
    ]);
    expect(body.truncated).toBe(false);
  });

  it('refuses ids that are not fund ids, and too many of them', async () => {
    const { app } = build();
    expect((await app.request('/funds/library?ids=not-an-id')).status).toBe(400);
    const many = Array.from(
      { length: 101 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    ).join(',');
    expect((await app.request(`/funds/library?ids=${many}`)).status).toBe(400);
  });
});

describe('changing the library', () => {
  it('adds a fund, as the admin who added it', async () => {
    const { app, rows } = build();
    const response = await send(app, 'POST', '/library', BALANCED);
    expect(response.status).toBe(201);
    const { fund } = await response.json();
    expect(fund).toMatchObject({ name: 'Allan Gray Balanced', annualCost: 1.42, archived: false });
    expect(rows[0].createdBy).toBe('admin-1');
  });

  it('keeps the fact sheet link and returns it with the fund', async () => {
    const { app } = build();
    const res = await send(app, 'POST', '/library', BALANCED);
    expect(res.status).toBe(201);
    const { fund } = (await res.json()) as { fund: Record<string, unknown> };
    expect(fund).toMatchObject({
      factSheetUrl: BALANCED.factSheetUrl,
      returns: BALANCED.returns,
    });
  });

  it('refuses a fact sheet link that is not https', async () => {
    const { app } = build();
    const res = await send(app, 'POST', '/library', {
      ...BALANCED,
      factSheetUrl: 'http://example.com/sheet.pdf',
    });
    expect(res.status).toBe(400);
  });

  it('refuses a fund whose asset classes do not add up to 100%', async () => {
    const { app, rows } = build();
    const response = await send(app, 'POST', '/library', {
      ...BALANCED,
      mix: { ...BALANCED.mix, equity: 80 },
    });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.code).toBe('VALIDATION_FAILED');
    expect(body.fields.mix).toMatch(/118/);
    expect(rows).toHaveLength(0);
  });

  it('refuses a second fund with the same name, however it is written', async () => {
    const { app } = build();
    await send(app, 'POST', '/library', BALANCED);
    const response = await send(app, 'POST', '/library', {
      ...BALANCED,
      name: 'allan-gray  BALANCED',
    });
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe('DUPLICATE_FUND');
  });

  it('refuses a second fund with the same ISIN, and names the ISIN as the clash', async () => {
    const { app } = build();
    const isin = 'ZAE000001012';
    const first = await send(app, 'POST', '/library', { ...BALANCED, isin: 'zae0 0000 1012' });
    expect((await first.json()).fund.isin).toBe(isin);
    const second = await send(app, 'POST', '/library', { ...BALANCED, name: 'AG Balanced', isin });
    expect(second.status).toBe(409);
    expect((await second.json()).code).toBe('DUPLICATE_ISIN');
  });

  it('changes a fund and archives it, which frees its name', async () => {
    const { app } = build();
    const { fund } = await (await send(app, 'POST', '/library', BALANCED)).json();

    const changed = await send(app, 'PUT', `/library/${fund.id}`, { ...BALANCED, annualCost: 1.3 });
    expect(changed.status).toBe(200);
    expect((await changed.json()).fund.annualCost).toBe(1.3);

    const archived = await send(app, 'PUT', `/library/${fund.id}`, { ...BALANCED, archived: true });
    expect((await archived.json()).fund.archived).toBe(true);
    expect((await send(app, 'POST', '/library', BALANCED)).status).toBe(201);
  });

  it('answers 404 for a fund it does not have', async () => {
    const { app } = build();
    expect((await send(app, 'PUT', '/library/not-a-uuid', BALANCED)).status).toBe(404);
    expect(
      (await send(app, 'PUT', '/library/00000000-0000-4000-8000-000000000999', BALANCED)).status,
    ).toBe(404);
  });

  it('lets only admins add or change a fund, while anyone signed in may read', async () => {
    const { app, rows } = build({ admin: false });
    expect((await send(app, 'POST', '/library', BALANCED)).status).toBe(403);
    expect(
      (await send(app, 'PUT', '/library/00000000-0000-4000-8000-000000000001', BALANCED)).status,
    ).toBe(403);
    expect(rows).toHaveLength(0);
    expect((await app.request('/funds/library')).status).toBe(200);
  });
});

describe('how many policies hold each fund', () => {
  it('answers the counts by fund id to an admin', async () => {
    const { app, counts } = build();
    counts['fund-a'] = 14;
    counts['fund-b'] = 3;
    const response = await app.request('/funds/library/usage');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ counts: { 'fund-a': 14, 'fund-b': 3 } });
  });

  it('refuses the counts to anyone but an admin, as they read every client', async () => {
    const { app, counts } = build({ admin: false });
    counts['fund-a'] = 14;
    const response = await app.request('/funds/library/usage');
    expect(response.status).toBe(403);
  });

  it('reads the counts from fund_policy_counts(), which returns bigints as strings', async () => {
    const rpc = vi.fn(async () => ({
      data: [
        { fund_id: 'fund-a', policies: '14' },
        { fund_id: 'fund-b', policies: 3 },
      ],
      error: null,
    }));
    const store = createSupabaseFundStore({ rpc } as never);
    expect(await store.policyCounts()).toEqual({ 'fund-a': 14, 'fund-b': 3 });
    expect(rpc).toHaveBeenCalledWith('fund_policy_counts');
  });
});

describe('fund store queries', () => {
  /** A query builder that records each call and answers `result`. */
  function recordingClient(result: { data: unknown; error: unknown }) {
    const calls: Array<[string, unknown[]]> = [];
    const builder: Record<string, unknown> = {};
    for (const name of [
      'from',
      'select',
      'is',
      'not',
      'or',
      'order',
      'range',
      'limit',
      'update',
      'eq',
      'maybeSingle',
    ]) {
      builder[name] = (...args: unknown[]) => {
        calls.push([name, args]);
        return builder;
      };
    }
    builder.then = (resolve: (value: unknown) => void) => resolve(result);
    return { client: builder as never, calls };
  }

  it('normalises searches, excludes archived rows and uses one extra match to indicate truncation', async () => {
    const rows = ['Growth Income A', 'Growth Income B'].map((name) => ({
      ...rowFromInput({ ...BALANCED, name }),
      archived_at: null,
      on_website: false,
    }));
    const { client, calls } = recordingClient({ data: rows, error: null });
    const page = await createSupabaseFundStore(client).list({ q: 'Growth & Income', limit: 1 });
    expect(calls).toContainEqual(['is', ['archived_at', null]]);
    expect(calls).toContainEqual(['range', [0, 1]]);
    expect(calls).toContainEqual([
      'or',
      [
        'name_key.ilike.%growth%income%,manager.ilike.%growth%income%,asisa_category.ilike.%growth%income%,isin.ilike.%growth%income%',
      ],
    ]);
    expect(page).toMatchObject({
      funds: [{ name: 'Growth Income A', archived: false }],
      truncated: true,
    });
  });

  it('omits search and archive filters when requesting the entire library', async () => {
    const { client, calls } = recordingClient({ data: null, error: null });
    const list = await createSupabaseFundStore(client).list({ includeArchived: true, limit: 5 });
    expect(list).toEqual({ funds: [], truncated: false });
    expect(calls.map(([name]) => name)).not.toContain('is');
    expect(calls.map(([name]) => name)).not.toContain('or');
  });

  it('keeps the original archive date on edits and clears it on restore', async () => {
    const archived_at = '2026-04-02T07:00:00Z';
    for (const archived of [true, false]) {
      const { client, calls } = recordingClient({
        data: { ...rowFromInput(BALANCED), archived_at },
        error: null,
      });
      await createSupabaseFundStore(client).update('f1', BALANCED, archived, 'admin-1');
      const update = calls.find(([name]) => name === 'update')?.[1][0];
      expect(update).toMatchObject({
        archived_at: archived ? archived_at : null,
        updated_by: 'admin-1',
      });
    }
  });

  it('forgets the last look at the sheet when the fund gets another link, and only then', async () => {
    for (const link of [BALANCED.factSheetUrl, 'https://example.com/another.pdf']) {
      const { client, calls } = recordingClient({
        data: { ...rowFromInput(BALANCED), archived_at: null },
        error: null,
      });
      const input = { ...BALANCED, factSheetUrl: link };
      await createSupabaseFundStore(client).update('f1', input, false, 'admin-1');
      const update = calls.find(([name]) => name === 'update')?.[1][0] as Record<string, unknown>;
      const forgotten = { fact_sheet_check: null, fact_sheet_checked_at: null };
      if (link === BALANCED.factSheetUrl) expect(update).not.toHaveProperty('fact_sheet_check');
      else expect(update).toMatchObject(forgotten);
    }
  });

  it('asks for active funds whose sheet is old and whose last look is old, oldest look first', async () => {
    const { client, calls } = recordingClient({ data: [], error: null });
    await createSupabaseFundStore(client).dueForCheck({
      sheetBefore: '2026-11-16',
      checkedBefore: '2026-12-13T01:47:00.000Z',
      limit: 3,
    });
    expect(calls.filter(([name]) => name !== 'select')).toEqual([
      ['from', ['funds']],
      ['is', ['archived_at', null]],
      ['or', ['fact_sheet_url.not.is.null,newer_sheet_url.not.is.null']],
      ['or', ['fact_sheet_date.is.null,fact_sheet_date.lt."2026-11-16"']],
      ['or', ['sheet_seen_date.is.null,sheet_seen_date.lt."2026-11-16"']],
      ['or', ['fact_sheet_checked_at.is.null,fact_sheet_checked_at.lt."2026-12-13T01:47:00.000Z"']],
      [
        'or',
        [
          'fact_sheet_check.is.null,fact_sheet_check.neq.link_only,fact_sheet_checked_at.lt."2026-11-16"',
        ],
      ],
      ['order', ['fact_sheet_checked_at', { ascending: true, nullsFirst: true }]],
      ['limit', [3]],
    ]);
  });

  it('records a look, and cuts a long note to what the table keeps', async () => {
    const { client, calls } = recordingClient({ data: null, error: null });
    await createSupabaseFundStore(client).recordCheck('f1', {
      at: '2026-12-16T01:47:00.000Z',
      result: 'failed',
      note: 'x'.repeat(CHECK_NOTE_MAX + 50),
    });
    expect(calls).toEqual([
      ['from', ['funds']],
      [
        'update',
        [
          {
            fact_sheet_checked_at: '2026-12-16T01:47:00.000Z',
            fact_sheet_check: 'failed',
            fact_sheet_check_note: 'x'.repeat(CHECK_NOTE_MAX),
          },
        ],
      ],
      ['eq', ['id', 'f1']],
    ]);
  });

  it('keeps the file that was read only if the fund has not changed since', async () => {
    const { client, calls } = recordingClient({ data: null, error: null });
    await createSupabaseFundStore(client).recordCheck(
      'f1',
      { at: '2026-12-16T01:47:00.000Z', result: 'held', note: 'Another class.' },
      { hash: 'h1', fundUpdatedAt: '2026-12-01T00:00:00+00:00' },
    );
    expect(calls.slice(-3)).toEqual([
      ['update', [{ sheet_hash: 'h1' }]],
      ['eq', ['id', 'f1']],
      ['eq', ['updated_at', '2026-12-01T00:00:00+00:00']],
    ]);
  });
});

describe('the store mapping', () => {
  it('reads numerics that Postgres returns as strings', () => {
    const row: FundRow = {
      id: 'f1',
      name: 'Allan Gray Balanced',
      manager: null,
      asisa_category: null,
      equity: '62.000',
      bonds: '18.000',
      property: null,
      cash: '20',
      other: null,
      offshore: '29.5',
      annual_cost: '1.420',
      fact_sheet_date: '2026-09-30',
      fact_sheet_url: 'https://www.allangray.co.za/fact-sheets/balanced.pdf',
      return_1y: '14.200',
      return_3y: '-2.5',
      return_5y: null,
      return_10y: 9,
      fact_sheet_checked_at: null,
      fact_sheet_check: null,
      fact_sheet_check_note: null,
      archived_at: null,
      on_website: false,
      updated_at: '2026-12-13T00:00:00Z',
    };
    expect(fundFromRow(row)).toMatchObject({
      mix: { equity: 62, bonds: 18, property: null, cash: 20, other: null },
      offshore: 29.5,
      annualCost: 1.42,
      factSheetUrl: 'https://www.allangray.co.za/fact-sheets/balanced.pdf',
      returns: { y1: 14.2, y3: -2.5, y5: null, y10: 9, si: null },
      factSheetCheck: null,
      archived: false,
    });
  });

  it("reads the refresh's last look, and ignores a result it does not know", () => {
    const row = {
      id: 'f1',
      name: 'Allan Gray Balanced',
      fact_sheet_checked_at: '2026-12-16T01:47:00Z',
      fact_sheet_check: 'held',
      fact_sheet_check_note: 'Left for an admin to check: Equity moved from 60% to 30%.',
      archived_at: null,
      on_website: false,
      updated_at: '2026-12-13T00:00:00Z',
    } as FundRow;
    expect(fundFromRow(row).factSheetCheck).toEqual({
      at: '2026-12-16T01:47:00Z',
      result: 'held',
      note: 'Left for an admin to check: Equity moved from 60% to 30%.',
    });
    expect(fundFromRow({ ...row, fact_sheet_check: 'skipped' }).factSheetCheck).toBeNull();
  });

  it('writes the name key with the row', () => {
    expect(rowFromInput(BALANCED)).toMatchObject({
      name_key: 'allan gray balanced',
      asisa_category: 'SA Multi-Asset High Equity',
      equity: 62,
      annual_cost: 1.42,
      fact_sheet_url: 'https://www.allangray.co.za/fact-sheets/balanced.pdf',
      return_1y: 14.2,
      return_3y: 11.8,
      return_5y: 9.6,
      return_10y: null,
    });
  });

  it('lets only letters, digits and spaces into a search', () => {
    expect(searchTerm('a,b.c(d):e*%')).toBe('a b c d e');
    expect(searchTerm(undefined)).toBe('');
  });
});
