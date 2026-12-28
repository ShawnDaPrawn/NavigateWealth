/**
 * Approving new figures and pasting them in: who may do each, what reaches
 * the fund, and what is refused with a reason.
 */
import { readFileSync } from 'node:fs';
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

import type { FundDraft } from '../../../../shared/funds/draft';
import type { FundInput } from '../../../../shared/funds/fund';
import { createFundsApp } from '../app';
import { createSupabaseDraftStore } from '../draft-store';
import { DuplicateIsinError, rowFromInput } from '../fund-store';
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
    fake.drafts.propose({
      fundId: fund.id,
      input,
      problems,
      source: 'sheet',
      linkWas: fund.factSheetUrl,
      userId: null,
    });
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
    const { post, propose, proposed, rows, store, drafts } = await build();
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
    vi.spyOn(drafts, 'approve').mockResolvedValueOnce('changed');
    const answer = await (await post('/approve', { ids: proposed.map((p) => p.id) })).json();
    expect(answer.approved).toEqual(['00000000-0000-4000-9000-000000000099']);
    expect(answer.refused[0].reason).toMatch(/Try again/);
    expect(proposed[0].state).toBe('open');
    expect(rows[1].factSheetDate).toBe('2026-11-30');
  });

  it('answers for each fund by itself when one cannot be saved, or its note cannot', async () => {
    const { post, propose, proposed, rows, store, drafts } = await build();
    await propose();
    const other = await store.create({ ...FUND, name: 'Satrix Top 40', isin: null }, 'admin-1');
    const input = { ...NEW, name: 'Satrix Top 40', isin: null };
    const rest = { problems: [], source: 'sheet' as const, linkWas: null, userId: null };
    await drafts.propose({ fundId: other.id, input, ...rest });
    const [saved, failed] = proposed.map((p) => p.id);
    const approve = drafts.approve.bind(drafts);
    vi.spyOn(drafts, 'approve').mockImplementation(async (draft, ...args) => {
      if (draft.id === failed) throw new Error('down');
      return approve(draft, ...args);
    });
    vi.spyOn(store, 'recordCheck').mockRejectedValue(new Error('down'));

    const response = await post('/approve', { ids: [saved, failed] });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      approved: [saved],
      refused: [
        { id: failed, fund: 'Satrix Top 40', reason: expect.stringMatching(/could not be saved/) },
      ],
    });
    expect(rows[0].annualCost).toBe(1.42);
  });

  it('does not save figures turned down while they were being approved', async () => {
    const { post, propose, proposed, rows, drafts, fund } = await build();
    await propose();
    const read = drafts.open;
    vi.spyOn(drafts, 'open').mockImplementationOnce(async (ids) => {
      const open = await read(ids);
      await drafts.dismiss(proposed[0].id, 'owner-2');
      return open;
    });
    const answer = await (await post('/approve', { ids: [proposed[0].id] })).json();
    expect(answer.approved).toEqual([]);
    expect(answer.refused).toEqual([
      { id: proposed[0].id, fund: fund.name, reason: 'These figures are no longer waiting.' },
    ]);
    expect(rows[0]).toMatchObject({ annualCost: 1.4, factSheetCheck: null });
    expect(proposed[0]).toMatchObject({ state: 'dismissed', decidedBy: 'owner-2' });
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

describe('POST /funds/drafts/paste', () => {
  const HEADER =
    'fund, isin, sheet_date, sheet_link, return_1y, return_3y, return_since_inception, annual_fee';

  it('puts good lines up for approval and says why the rest were not', async () => {
    const { post, proposed, rows } = await build();
    const text = [
      HEADER,
      'Allan Gray Balanced Fund, ZAE000001012, 2026-11-30, https://example.com/nov.pdf, 14.2, 11, 14.1, 1.42',
      // The same fund again, by its name alone.
      'Allan Gray Balanced Fund, , 2026-11-30, https://example.com/nov.pdf, 1, 1, 1, 1',
      'Unknown Fund, ZAE000004412, 2026-11-30, https://example.com/x.pdf, 1, 1, 1, 1',
    ].join('\n');
    const answer = await (await post('/paste', { text })).json();

    expect(answer.added).toBe(1);
    expect(answer.refused).toEqual([
      {
        line: 3,
        fund: 'Allan Gray Balanced Fund',
        reason: 'Listed twice; the first line was used.',
      },
      { line: 4, fund: 'Unknown Fund', reason: 'Not in the fund library.' },
    ]);
    expect(proposed).toHaveLength(1);
    expect(proposed[0]).toMatchObject({
      source: 'paste',
      userId: 'owner-1',
      problems: [],
      // The month's sheet may be at a new address, and the mix is kept.
      input: { factSheetUrl: 'https://example.com/nov.pdf', mix: FUND.mix, returns: { y1: 14.2 } },
    });
    expect(rows[0].returns.y1).toBe(12);
  });

  it('leaves figures from a later sheet waiting, and says so', async () => {
    const { post, propose, proposed } = await build();
    await propose({ ...NEW, factSheetDate: '2026-12-15' });
    const answer = await (
      await post('/paste', {
        text: 'fund,sheet_date,cost\nAllan Gray Balanced Fund,2026-11-30,1.5',
      })
    ).json();
    expect(answer.added).toBe(0);
    expect(answer.refused[0].reason).toMatch(/later fact sheet are already waiting/);
    expect(proposed.map((p) => p.state)).toEqual(['open']);
  });

  it('holds a pasted line to the fact sheet checks', async () => {
    const { post, proposed } = await build();
    const line = (name: string, date: string) =>
      post('/paste', { text: `${HEADER}\n${name}, ZAE000001012, ${date}, , 14, 11, 14, 1.4` });
    const reason = async (res: Response) => (await res.json()).refused[0].reason;
    expect(await reason(await line('Coronation Top 20', '2026-11-30'))).toMatch(/not this fund/);
    expect(await reason(await line('Allan Gray Balanced', '2026-09-30'))).toMatch(/older/);
    expect(await reason(await line('Allan Gray Balanced', '2027-01-31'))).toMatch(/after today/);
    expect(proposed).toHaveLength(0);
  });

  it('is for admins, and needs some text', async () => {
    expect((await (await build({ admin: false })).post('/paste', { text: 'x' })).status).toBe(403);
    expect((await (await build()).post('/paste', { text: ' ' })).status).toBe(400);
  });
});

describe('the drafts table', () => {
  /** Answers each query in turn, and records every call. */
  function recordingClient(...answers: unknown[]) {
    const calls: Array<[string, unknown[]]> = [];
    const builder: Record<string, unknown> = {};
    for (const name of [
      'from',
      'select',
      'insert',
      'update',
      'eq',
      'is',
      'in',
      'lte',
      'order',
      'range',
      'rpc',
    ]) {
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
    linkWas: FUND.factSheetUrl,
    userId: null,
  };

  it('replaces what waits, adds the new figures and notes the sheet as seen', async () => {
    const { client, calls } = recordingClient();
    expect(await createSupabaseDraftStore(client).propose(draft)).toBe(true);
    expect(calls.filter(([name]) => name === 'from').map(([, args]) => args[0])).toEqual([
      'fund_drafts',
      'fund_drafts',
      'funds',
    ]);
    expect(calls.find(([name]) => name === 'insert')?.[1][0]).toMatchObject({
      fund_id: 'f1',
      sheet_date: '2026-11-30',
      problems: ['x'],
      link_was: FUND.factSheetUrl,
      created_by: null,
    });
    expect(calls).toContainEqual(['update', [{ sheet_seen_date: '2026-11-30' }]]);
  });

  it('reads past the first page when more wait than one answer holds', async () => {
    const row = (n: number) => ({
      id: `d${n}`,
      input: NEW,
      source: 'sheet',
      fund: { id: `f${n}`, name: `Fund ${n}`, fact_sheet_date: null },
    });
    const page = Array.from({ length: 500 }, (_, n) => row(n));
    const { client, calls } = recordingClient({ data: page }, { data: [row(500)] });
    expect(await createSupabaseDraftStore(client).open()).toHaveLength(501);
    const ranges = calls.filter(([name]) => name === 'range').map(([, args]) => args);
    expect(ranges).toEqual([
      [0, 499],
      [500, 999],
    ]);
  });

  it('tries again when other figures got in between', async () => {
    const clash = { error: { code: '23505', message: 'duplicate key' } };
    const once = recordingClient({ error: null }, clash);
    expect(await createSupabaseDraftStore(once.client).propose(draft)).toBe(true);
    expect(once.calls.filter(([name]) => name === 'insert')).toHaveLength(2);
  });

  it('never replaces figures from a later sheet, nor marks this one as the last seen', async () => {
    const clash = { error: { code: '23505', message: 'duplicate key' } };
    const { client, calls } = recordingClient({ error: null }, clash, { error: null }, clash);
    expect(await createSupabaseDraftStore(client).propose(draft)).toBe(false);
    // Only what is no later may be replaced; one open draft a fund is the table's own rule.
    expect(calls.filter(([name]) => name === 'lte').map(([, args]) => args)).toEqual([
      ['sheet_date', '2026-11-30'],
      ['sheet_date', '2026-11-30'],
    ]);
    expect(calls.some(([name, args]) => name === 'from' && args[0] === 'funds')).toBe(false);
  });

  it('dismisses only what is still open, and says whether it was', async () => {
    const { client, calls } = recordingClient({ data: [{ id: 'd1' }], error: null });
    const store = createSupabaseDraftStore(client);
    expect(await store.dismiss('d1', 'owner-1')).toBe(true);
    expect(calls).toContainEqual(['eq', ['state', 'open']]);
    const gone = createSupabaseDraftStore(recordingClient({ data: [], error: null }).client);
    expect(await gone.dismiss('d1', 'owner-1')).toBe(false);
  });

  it('approves in one step, and tells a clash from a failure', async () => {
    const waiting = { id: 'd1', fund: { updatedAt: 't1' } } as FundDraft;
    const approve = (answer: unknown) =>
      createSupabaseDraftStore(recordingClient(answer).client).approve(waiting, NEW, 'owner-1');
    expect(await approve({ data: 'approved', error: null })).toBe('approved');
    expect(await approve({ data: 'gone', error: null })).toBe('gone');
    await expect(
      approve({ data: null, error: { code: '23505', message: 'funds_isin_active_idx' } }),
    ).rejects.toBeInstanceOf(DuplicateIsinError);
    await expect(approve({ data: null, error: { message: 'down' } })).rejects.toThrow('down');
    await expect(approve({ data: null, error: null })).rejects.toThrow('no answer');
  });

  it('sends every column the database function saves', () => {
    const sql = readFileSync('supabase/migrations/20261226171917_approve_fund_draft.sql', 'utf8');
    const saved = [...sql.matchAll(/(\w+) = r\.(\w+)/g)].map(([, to, from]) => {
      expect(to).toBe(from);
      return to;
    });
    expect(saved.sort()).toEqual(Object.keys(rowFromInput(NEW)).sort());
  });

  it('throws what the database says when a read or a write fails', async () => {
    const down = { data: null, error: { message: 'down' } };
    const store = () => createSupabaseDraftStore(recordingClient(down).client);
    await expect(store().open()).rejects.toThrow('fund drafts read failed: down');
    await expect(store().dismiss('d', 'u')).rejects.toThrow('down');
    await expect(store().propose(draft)).rejects.toThrow('down');
  });
});
