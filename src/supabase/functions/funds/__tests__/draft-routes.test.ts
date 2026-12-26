/**
 * Approving new figures: who may do it, what reaches
 * the fund, and what is refused with a reason.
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
import { createSupabaseDraftStore } from '../draft-store';
import { createFakeFundStore } from './fakes';

const NOW = new Date('2026-12-16T10:00:00Z');
const allow: MiddlewareHandler = async (_c, next) => next();
const refuse: MiddlewareHandler = async (c) => c.json({ code: 'FORBIDDEN' }, 403);

const FUND: FundInput = {
  name: 'Allan Gray Balanced Fund',
  manager: 'Allan Gray',
  asisaCategory: 'SA Multi-Asset High Equity',
  isin: 'ZAE000001012',
  shareClass: 'A',
  currency: 'ZAR',
  inceptionDate: null,
  mix: { equity: 60, bonds: 20, property: 3, cash: 9, other: 8 },
  offshore: 28,
  annualCost: 1.4,
  factSheetDate: '2026-10-31',
  factSheetUrl: 'https://example.com/oct.pdf',
  returns: { y1: 12, y3: 10, y5: null, y10: null, si: 14 },
};
const NEW: FundInput = { ...FUND, factSheetDate: '2026-11-30', annualCost: 1.42 };

async function build(roles: { admin?: boolean; owner?: boolean } = {}) {
  const fake = createFakeFundStore();
  const fund = await fake.store.create(FUND, 'admin-1');
  const app = createFundsApp({
    guard: async (c, next) => {
      (c as unknown as { set(k: string, v: unknown): void }).set('user', { id: 'owner-1' });
      await next();
    },
    adminGuard: roles.admin === false ? refuse : allow,
    ownerGuard: roles.owner === false ? refuse : allow,
    store: () => fake.store,
    drafts: () => fake.drafts,
    now: () => NOW,
  });
  const post = (path: string, body?: unknown) =>
    app.request(`/funds/drafts${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
  const propose = (input = NEW, problems: string[] = []) =>
    fake.drafts.propose({ fundId: fund.id, input, problems, source: 'sheet', userId: null });
  return { ...fake, app, fund, post, propose };
}

describe('GET /funds/drafts', () => {
  it('lists what is waiting, beside the fund as it is now', async () => {
    const { app, propose, fund } = await build();
    await propose();
    const { drafts } = await (await app.request('/funds/drafts')).json();
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      fund: { id: fund.id, annualCost: 1.4 },
      input: { annualCost: 1.42 },
      problems: [],
    });
  });

  it('is for admins', async () => {
    const { app } = await build({ admin: false });
    expect((await app.request('/funds/drafts')).status).toBe(403);
  });
});

describe('POST /funds/drafts/approve', () => {
  it('saves the figures as the approver, and records it on the fund', async () => {
    const { post, propose, proposed, rows } = await build();
    await propose();
    const answer = await (await post('/approve', { ids: [proposed[0].id] })).json();

    expect(answer).toEqual({ approved: [proposed[0].id], refused: [] });
    expect(rows[0]).toMatchObject({
      annualCost: 1.42,
      factSheetDate: '2026-11-30',
      updatedBy: 'owner-1',
      factSheetCheck: { result: 'updated', note: 'Approved the figures dated 30 Nov 2026.' },
    });
    expect(proposed[0]).toMatchObject({ state: 'approved', decidedBy: 'owner-1' });
  });

  it('is refused to an admin who is not a super admin, and changes nothing', async () => {
    const { post, propose, proposed, rows } = await build({ owner: false });
    await propose();
    expect((await post('/approve', { ids: [proposed[0].id] })).status).toBe(403);
    expect((await post(`/${proposed[0].id}/dismiss`)).status).toBe(403);
    expect(rows[0].annualCost).toBe(1.4);
    expect(proposed[0].state).toBe('open');
  });

  it('keeps an edit made while the figures waited', async () => {
    const { post, propose, proposed, rows, store, fund } = await build();
    await propose();
    await store.update(fund.id, { ...FUND, name: 'Allan Gray Balanced' }, false, 'admin-2');
    await post('/approve', { ids: [proposed[0].id] });
    expect(rows[0]).toMatchObject({ name: 'Allan Gray Balanced', annualCost: 1.42 });
  });

  it('refuses one that changed under it, and still saves the others', async () => {
    const { post, propose, proposed, rows, store } = await build();
    await propose();
    const other = await store.create(
      { ...FUND, name: 'Satrix Top 40', isin: 'ZAE000004412' },
      'admin-1',
    );
    proposed.push({
      ...proposed[0],
      id: '00000000-0000-4000-9000-000000000099',
      fundId: other.id,
      input: { ...NEW, name: 'Satrix Top 40', isin: 'ZAE000004412' },
    });
    vi.spyOn(store, 'saveReading').mockResolvedValueOnce(null);
    const answer = await (await post('/approve', { ids: proposed.map((p) => p.id) })).json();
    expect(answer.approved).toEqual(['00000000-0000-4000-9000-000000000099']);
    expect(answer.refused[0].reason).toMatch(/Try again/);
    expect(proposed[0].state).toBe('open');
    expect(rows[1].factSheetDate).toBe('2026-11-30');
  });

  it('says when figures are no longer waiting, and refuses a body that names none', async () => {
    const { post, propose, proposed } = await build();
    await propose();
    await propose({ ...NEW, annualCost: 1.43 });
    const answer = await (await post('/approve', { ids: [proposed[0].id] })).json();
    expect(answer).toMatchObject({ approved: [], refused: [{ id: proposed[0].id }] });
    expect((await post('/approve', { ids: [] })).status).toBe(400);
    expect((await post('/approve', { ids: ['x,y'] })).status).toBe(400);
  });
});

describe('POST /funds/drafts/:id/dismiss', () => {
  it('keeps the current figures, once', async () => {
    const { post, propose, proposed, rows } = await build();
    await propose();
    expect((await post(`/${proposed[0].id}/dismiss`)).status).toBe(200);
    expect(rows[0].annualCost).toBe(1.4);
    expect(proposed[0].state).toBe('dismissed');
    expect((await post(`/${proposed[0].id}/dismiss`)).status).toBe(404);
  });
});

describe('the drafts table', () => {
  /** Answers each query in turn, and records every call. */
  function recordingClient(...answers: unknown[]) {
    const calls: Array<[string, unknown[]]> = [];
    const builder: Record<string, unknown> = {};
    for (const name of ['from', 'select', 'insert', 'update', 'eq', 'is', 'in', 'limit']) {
      builder[name] = (...args: unknown[]) => {
        calls.push([name, args]);
        return builder;
      };
    }
    builder.then = (resolve: (v: unknown) => void) => resolve(answers.shift() ?? { error: null });
    return { client: () => builder as never, calls };
  }
  const draft = {
    fundId: 'f1',
    input: NEW,
    problems: ['x'],
    source: 'sheet' as const,
    userId: null,
  };

  it('replaces what waits, adds the new figures and notes the sheet as seen', async () => {
    const { client, calls } = recordingClient();
    await createSupabaseDraftStore(client).propose(draft);
    expect(calls.filter(([name]) => name === 'from').map(([, args]) => args[0])).toEqual([
      'fund_drafts',
      'fund_drafts',
      'funds',
    ]);
    expect(calls.find(([name]) => name === 'insert')?.[1][0]).toMatchObject({
      fund_id: 'f1',
      sheet_date: '2026-11-30',
      problems: ['x'],
      created_by: null,
    });
    expect(calls).toContainEqual(['update', [{ sheet_seen_date: '2026-11-30' }]]);
  });

  it('tries again when other figures got in between, and gives up after that', async () => {
    const clash = { error: { code: '23505', message: 'duplicate key' } };
    const once = recordingClient({ error: null }, clash);
    await createSupabaseDraftStore(once.client).propose(draft);
    expect(once.calls.filter(([name]) => name === 'insert')).toHaveLength(2);
    const twice = recordingClient({ error: null }, clash, { error: null }, clash);
    await expect(createSupabaseDraftStore(twice.client).propose(draft)).rejects.toThrow(
      /duplicate key/,
    );
  });

  it('decides only what is still open, and says whether it was', async () => {
    const { client, calls } = recordingClient({ data: [{ id: 'd1' }], error: null });
    const store = createSupabaseDraftStore(client);
    expect(await store.decide('d1', 'approved', 'owner-1')).toBe(true);
    expect(calls).toContainEqual(['eq', ['state', 'open']]);
    const gone = createSupabaseDraftStore(recordingClient({ data: [], error: null }).client);
    expect(await gone.decide('d1', 'approved', 'owner-1')).toBe(false);
  });

  it('throws what the database says when a read or a write fails', async () => {
    const down = { data: null, error: { message: 'down' } };
    const store = () => createSupabaseDraftStore(recordingClient(down).client);
    await expect(store().open()).rejects.toThrow('fund drafts read failed: down');
    await expect(store().decide('d', 'dismissed', 'u')).rejects.toThrow('down');
    await expect(store().propose(draft)).rejects.toThrow('down');
  });
});
