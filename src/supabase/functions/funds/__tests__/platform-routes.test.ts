/** Platform lists: who may save one, what is added, and what leaves the website. */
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
import type { PlatformAnswer } from '../../../../shared/funds/platforms';
import { createFundsApp } from '../app';
import { createSupabasePlatformStore } from '../platform-store';
import { createFakeFundStore } from './fakes';

const allow: MiddlewareHandler = async (_c, next) => next();
const refuse: MiddlewareHandler = async (c) => c.json({ code: 'FORBIDDEN' }, 403);

const FUND = {
  name: 'Allan Gray Balanced Fund',
  isin: 'ZAE000001012',
  currency: 'ZAR',
  mix: {},
  returns: {},
} as unknown as FundInput;
const NEW = {
  name: 'Coronation Top 20 Fund',
  manager: 'Coronation',
  category: 'SA Equity General',
  isin: 'ZAE000001038',
  shareClass: 'A',
  annualCost: 1.4,
  currency: 'ZAR',
  sheetUrl: 'https://example.com/top20.pdf',
  others: [{ isin: 'ZAE000001046', shareClass: 'P', annualCost: 0.9 }],
};

async function build(roles: { admin?: boolean; owner?: boolean } = {}) {
  const fake = createFakeFundStore();
  const fund = await fake.store.create(FUND, 'owner-1');
  const app = createFundsApp({
    guard: async (c, next) => {
      (c as unknown as { set(k: string, v: unknown): void }).set('user', { id: 'owner-1' });
      return next();
    },
    adminGuard: roles.admin === false ? refuse : allow,
    ownerGuard: roles.owner === false ? refuse : allow,
    store: () => fake.store,
    drafts: () => fake.drafts,
    platforms: () => fake.platforms,
    now: () => new Date('2026-12-26T10:00:00Z'),
  });
  const save = async (body: unknown) => {
    const res = await app.request('/funds/platforms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, answer: (await res.json()) as PlatformAnswer };
  };
  return { ...fake, app, fund, save };
}

describe('who may use it', () => {
  it('lets an admin read and only a super admin save', async () => {
    const { app, save, links } = await build({ owner: false });
    expect((await app.request('/funds/platforms')).status).toBe(200);
    expect((await save({ platform: 'INN8', add: [NEW] })).status).toBe(403);
    expect(links).toEqual([]);
    const client = await build({ admin: false });
    expect((await client.app.request('/funds/platforms')).status).toBe(403);
  });
});

describe('POST /funds/platforms', () => {
  it('links a class to its fund and adds a new fund with every class listed', async () => {
    const { save, fund, rows, links } = await build();
    const { answer } = await save({
      platform: 'INN8',
      links: [{ isin: 'ZAE000001020', shareClass: 'C', annualCost: 1.1, fundId: fund.id }],
      add: [NEW],
    });
    expect(answer).toEqual({ added: 1, linked: 1, removed: 0, offWebsite: [], refused: [] });
    expect(rows[1]).toMatchObject({
      name: 'Coronation Top 20 Fund',
      asisaCategory: 'SA Equity General',
      factSheetUrl: 'https://example.com/top20.pdf',
      annualCost: 1.4,
      // The page shows the whole range, so an added fund goes straight on it.
      onWebsite: true,
    });
    expect(links.map((l) => [l.isin, l.fundId, l.seenOn])).toEqual([
      ['ZAE000001020', fund.id, '2026-12-26'],
      ['ZAE000001038', rows[1].id, '2026-12-26'],
      ['ZAE000001046', rows[1].id, '2026-12-26'],
    ]);
  });

  it('keeps an added fund with no manager off the website', async () => {
    const { save, rows } = await build();
    expect((await save({ platform: 'INN8', add: [{ ...NEW, manager: null }] })).answer.added).toBe(
      1,
    );
    expect(rows[1].onWebsite).toBe(false);
  });

  it('takes no figures from the request for an added fund', async () => {
    const { save, rows } = await build();
    await save({
      platform: 'INN8',
      add: [{ ...NEW, returns: { y1: 99 }, factSheetDate: '2026-11-30', offshore: 40 }],
    });
    expect(rows[1]).toMatchObject({ factSheetDate: null, offshore: null });
    expect(rows[1].returns.y1).toBeNull();
  });

  it('refuses a fund already there and an unknown one, and saves the rest', async () => {
    const { save, links } = await build();
    const { answer } = await save({
      platform: 'INN8',
      links: [{ isin: 'ZAE000001020', fundId: '00000000-0000-4000-8000-999999999999' }],
      add: [{ ...NEW, name: 'allan gray balanced fund' }, { ...NEW, isin: 'ZAE000001013' }, NEW],
    });
    expect(answer.added).toBe(1);
    expect(answer.refused.map((r) => r.reason)).toEqual([
      'The fund is no longer in the library.',
      'A fund with this name is already in the library.',
      expect.stringMatching(/ISIN/),
    ]);
    expect(links).toHaveLength(2);
  });

  it('takes a fund off the website only when no platform has it any more', async () => {
    const { save, fund, store, rows } = await build();
    await store.setOnWebsite([fund.id], true, 'owner-1');
    const one = { isin: 'ZAE000001012', fundId: fund.id };
    await save({ platform: 'INN8', links: [one] });
    await save({ platform: 'Sanlam', links: [one] });

    const first = await save({ platform: 'INN8', remove: ['ZAE000001012'] });
    expect(first.answer).toMatchObject({ removed: 1, offWebsite: [] });
    expect(rows[0].onWebsite).toBe(true);

    const last = await save({ platform: 'Sanlam', remove: ['ZAE000001012'] });
    expect(last.answer.offWebsite).toEqual(['Allan Gray Balanced Fund']);
    expect(rows[0].onWebsite).toBe(false);
  });

  it('keeps a class both linked and removed in one request', async () => {
    const { save, fund, links } = await build();
    const one = { isin: 'ZAE000001012', fundId: fund.id };
    await save({ platform: 'INN8', links: [one], remove: ['ZAE000001012'] });
    expect(links).toHaveLength(1);
  });

  it.each([
    ['no platform', { links: [] }],
    ['a platform with spaces round it', { platform: ' INN8' }],
    ['links that are no list', { platform: 'INN8', links: 'all' }],
    ['too many to add', { platform: 'INN8', add: Array.from({ length: 151 }, () => NEW) }],
  ])('refuses %s', async (_what, body) => {
    const { save } = await build();
    expect((await save(body)).status).toBe(400);
  });
});

describe('the platforms table', () => {
  it('reads every page, and upserts on platform and ISIN', async () => {
    const row = {
      platform: 'INN8',
      isin: 'ZAE000001012',
      fund_id: 'f1',
      share_class: null,
      annual_cost: '1.400',
      seen_on: '2026-12-26',
    };
    const pages = [Array.from({ length: 1000 }, () => row), [row]];
    const range = vi.fn(async () => ({ data: pages.shift(), error: null }));
    const upsert = vi.fn(async () => ({ error: null }));
    const chain = { select: () => chain, order: () => chain, range, upsert };
    const store = createSupabasePlatformStore(() => ({ from: () => chain }) as never);

    const all = await store.all();
    expect(all).toHaveLength(1001);
    expect(all[0]).toMatchObject({ fundId: 'f1', annualCost: 1.4 });
    await store.save(
      'INN8',
      [{ isin: 'ZAE000001012', shareClass: 'A', annualCost: 1, fundId: 'f1' }],
      '2026-12-26',
    );
    expect(upsert).toHaveBeenCalledWith(
      [expect.objectContaining({ platform: 'INN8', fund_id: 'f1', seen_on: '2026-12-26' })],
      { onConflict: 'platform,isin' },
    );
  });
});
