/**
 * The public fund list: what anyone may read, who may choose the funds on it,
 * and that no figure on it changes without a super admin.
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

import type { FundInput } from '../../../../shared/funds/fund';
import { createFundsApp } from '../app';
import { createSupabaseFundStore } from '../fund-store';
import { createFakeFundStore } from './fakes';

const allow: MiddlewareHandler = async (_c, next) => next();
const refuse: MiddlewareHandler = async (c) => c.json({ code: 'FORBIDDEN' }, 403);

const FUND: FundInput = {
  name: 'Allan Gray Balanced Fund',
  manager: 'Allan Gray',
  asisaCategory: 'SA Multi-Asset High Equity',
  isin: 'ZAE000001012',
  shareClass: 'A',
  currency: 'ZAR',
  inceptionDate: '1999-10-01',
  mix: { equity: 60, bonds: 20, property: 3, cash: 9, other: 8 },
  offshore: 28,
  annualCost: 1.4,
  factSheetDate: '2026-11-30',
  factSheetUrl: 'https://example.com/nov.pdf',
  returns: { y1: 12, y3: 10, y5: 9, y10: null, si: 14 },
};

async function build(roles: { signedIn?: boolean; owner?: boolean } = {}) {
  const fake = createFakeFundStore();
  const fund = await fake.store.create(FUND, 'admin-1');
  const app = createFundsApp({
    guard: async (c, next) => {
      if (roles.signedIn === false) return c.json({ code: 'AUTH_REQUIRED' }, 401);
      (c as unknown as { set(k: string, v: unknown): void }).set('user', { id: 'user-1' });
      return next();
    },
    adminGuard: allow,
    ownerGuard: roles.owner === false ? refuse : allow,
    store: () => fake.store,
    drafts: () => fake.drafts,
  });
  const send = (method: string, path: string, body: unknown) =>
    app.request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  return { ...fake, app, fund, send };
}

describe('GET /funds/website', () => {
  it('answers anyone, with only what the page shows', async () => {
    const { app, fund, store } = await build({ signedIn: false });
    await store.setOnWebsite([fund.id], true, 'owner-1');
    const res = await app.request('/funds/website');

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300');
    expect(await res.json()).toEqual({
      funds: [
        {
          id: fund.id,
          name: 'Allan Gray Balanced Fund',
          manager: 'Allan Gray',
          category: 'SA Multi-Asset High Equity',
          shareClass: 'A',
          currency: 'ZAR',
          offshore: false,
          since: 1999,
          y1: 12,
          y3: 10,
          si: 14,
          annualFee: 1.4,
          sheetDate: '2026-11-30',
          sheetUrl: 'https://example.com/nov.pdf',
        },
      ],
    });
  });

  it('leaves out a fund nobody chose, an archived one, and one now with no manager', async () => {
    const { app, fund, store } = await build();
    const list = async () => (await (await app.request('/funds/website')).json()).funds;
    expect(await list()).toEqual([]);

    await store.setOnWebsite([fund.id], true, 'owner-1');
    await store.update(fund.id, { ...FUND, manager: null }, false, 'owner-1');
    expect(await list()).toEqual([]);

    await store.update(fund.id, FUND, true, 'owner-1');
    await store.update(fund.id, FUND, false, 'owner-1');
    // Brought back from the archive, it stays off until chosen again.
    expect(await list()).toEqual([]);
  });

  it.each([
    ['no annual cost', { annualCost: null }],
    ['no returns', { returns: { y1: null, y3: null, y5: null, y10: null, si: null } }],
    ['no fact sheet date', { factSheetDate: null }],
  ])('lists a fund with %s, but none of its figures', async (_what, change) => {
    const { app, fund, store } = await build();
    await store.setOnWebsite([fund.id], true, 'owner-1');
    await store.update(fund.id, { ...FUND, ...change }, false, 'owner-1');
    const { funds } = await (await app.request('/funds/website')).json();
    expect(funds).toEqual([
      expect.objectContaining({
        name: 'Allan Gray Balanced Fund',
        manager: 'Allan Gray',
        y1: null,
        y3: null,
        si: null,
        annualFee: null,
        sheetDate: null,
        sheetUrl: 'https://example.com/nov.pdf',
      }),
    ]);
  });

  it('opens nothing else: the library still needs a session', async () => {
    const { app, send } = await build({ signedIn: false });
    expect((await app.request('/funds/library')).status).toBe(401);
    expect((await app.request('/funds/drafts')).status).toBe(401);
    expect((await send('POST', '/funds/website', { add: [] })).status).toBe(401);
  });
});

describe('POST /funds/website', () => {
  it('adds and removes funds, once each', async () => {
    const { fund, send, rows } = await build();
    const add = () => send('POST', '/funds/website', { add: [fund.id] });
    expect(await (await add()).json()).toEqual({ added: 1, removed: 0, refused: [] });
    expect(await (await add()).json()).toEqual({ added: 0, removed: 0, refused: [] });
    expect(rows[0]).toMatchObject({ onWebsite: true, updatedBy: 'user-1' });
    const off = await send('POST', '/funds/website', { remove: [fund.id] });
    expect(await off.json()).toEqual({ added: 0, removed: 1, refused: [] });
  });

  it('is refused to an admin who is not a super admin', async () => {
    const { fund, send, rows } = await build({ owner: false });
    expect((await send('POST', '/funds/website', { add: [fund.id] })).status).toBe(403);
    expect(rows[0].onWebsite).toBe(false);
  });

  it('refuses a fund that is not ready, saying what it needs, and adds the rest', async () => {
    const { fund, send, store } = await build();
    const bare = await store.create(
      { ...FUND, name: 'Bare Fund', isin: null, manager: null },
      'admin-1',
    );
    const gone = '00000000-0000-4000-8000-000000000999';
    const res = await send('POST', '/funds/website', { add: [fund.id, bare.id, gone] });
    expect(await res.json()).toEqual({
      added: 1,
      removed: 0,
      refused: [
        { id: bare.id, fund: 'Bare Fund', reason: 'Still needs: asset manager.' },
        { id: gone, fund: '', reason: 'It is no longer in the library.' },
      ],
    });
  });

  it('refuses a body that names no funds', async () => {
    const { send } = await build();
    for (const body of [{}, { add: 'all' }, { add: ['x'] }, { add: Array(301).fill('x') }]) {
      expect((await send('POST', '/funds/website', body)).status).toBe(400);
    }
  });
});

describe('PUT /funds/library/:id, for a fund on the website', () => {
  const edit = async (owner: boolean, change: Partial<FundInput>, archived = false) => {
    const built = await build({ owner });
    await built.store.setOnWebsite([built.fund.id], true, 'owner-1');
    const res = await built.send('PUT', `/funds/library/${built.fund.id}`, {
      ...FUND,
      ...change,
      archived,
    });
    return { ...built, res };
  };

  it.each([
    ['a return', { returns: { ...FUND.returns, y1: 40 } }],
    ['the cost', { annualCost: 0.1 }],
    ['the share class', { shareClass: 'C' }],
    ['the start date', { inceptionDate: '2015-01-01' }],
    ['the fact sheet', { factSheetUrl: 'https://example.com/other.pdf' }],
  ])('refuses another admin who changes %s', async (_what, change) => {
    const { res, rows } = await edit(false, change);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('WEBSITE_FIGURES');
    expect(rows[0]).toMatchObject({ annualCost: 1.4, returns: { y1: 12 } });
  });

  it('lets another admin rename it or archive it, which takes it off', async () => {
    const renamed = await edit(false, { name: 'Allan Gray Balanced' });
    expect(renamed.res.status).toBe(200);
    expect(renamed.rows[0].onWebsite).toBe(true);
    const archived = await edit(false, {}, true);
    expect(archived.res.status).toBe(200);
    expect(archived.rows[0].onWebsite).toBe(false);
  });

  it('lets a super admin change its figures', async () => {
    const { res, rows } = await edit(true, { annualCost: 1.5 });
    expect(res.status).toBe(200);
    expect(rows[0].annualCost).toBe(1.5);
  });
});

describe('the website queries', () => {
  function recordingClient(answer: unknown) {
    const calls: Array<[string, unknown[]]> = [];
    const builder: Record<string, unknown> = {};
    for (const name of ['from', 'select', 'update', 'eq', 'is', 'in', 'order', 'range']) {
      builder[name] = (...args: unknown[]) => {
        calls.push([name, args]);
        return builder;
      };
    }
    builder.then = (resolve: (v: unknown) => void) => resolve(answer);
    return { store: createSupabaseFundStore(builder as never), calls };
  }

  it('reads only funds on the website and not archived', async () => {
    const { store, calls } = recordingClient({ data: [], error: null });
    expect(await store.onWebsite()).toEqual([]);
    expect(calls).toContainEqual(['eq', ['on_website', true]]);
    expect(calls).toContainEqual(['is', ['archived_at', null]]);
  });

  it('counts what changed, asks nothing for no ids, and throws a failure', async () => {
    const { store, calls } = recordingClient({
      data: [{ id: 'f1', name: 'Fund' }],
      error: null,
    });
    expect(await store.setOnWebsite([], true, 'u')).toBe(0);
    expect(calls).toHaveLength(0);
    expect(await store.setOnWebsite(['f1', 'f2'], true, 'u')).toBe(1);
    expect(calls).toContainEqual(['eq', ['on_website', false]]);
    const ids = Array.from({ length: 250 }, (_, n) => `f${n}`);
    expect(await store.setOnWebsite(ids, true, 'u')).toBe(3);
    expect(await store.byIds(ids)).toHaveLength(3);
    const sizes = calls.filter(([name]) => name === 'in').map(([, args]) => (args[1] as []).length);
    expect(sizes).toEqual([2, 100, 100, 50, 100, 100, 50]);
    const down = recordingClient({ data: null, error: { message: 'down' } }).store;
    await expect(down.onWebsite()).rejects.toThrow('down');
    await expect(down.setOnWebsite(['f1'], true, 'u')).rejects.toThrow('down');
  });
});
