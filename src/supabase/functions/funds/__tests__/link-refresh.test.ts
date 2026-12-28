/**
 * The link check: which links it moves, which it flags, and what it leaves for
 * the owner's approval. The web is injected; the lists are the real ones.
 *
 * Run: npx vitest run src/supabase/functions/funds
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

vi.mock('../../server/stderr-logger.ts', () => {
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() };
  return { logger: quiet, createModuleLogger: () => quiet };
});

import type { FundInput } from '../../../../shared/funds/fund';
import { createLinkSite, LINK_BATCH, LOOK_AT_ONCE, runLinkRefresh } from '../link-refresh';
import { createFakeFundStore } from './fakes';

const NOW = new Date('2026-12-28T00:03:00Z');
const AG = 'https://www.allangray.co.za/globalassets/documents-repository/fund/factsheet';
const OCTOBER = `${AG}/X%20Fund/Files/XF%20-%202026-10.pdf`;
const NOVEMBER = `${AG}/X%20Fund/Files/XF%20-%202026-11.pdf`;
const FIXED = 'https://example.com/x-fund.pdf';

const fund = (factSheetUrl: string, factSheetDate: string | null = null, n = 0): FundInput => ({
  name: `X Fund ${n}`,
  manager: 'X',
  asisaCategory: null,
  isin: null,
  shareClass: null,
  currency: 'ZAR',
  inceptionDate: null,
  mix: { equity: null, bonds: null, property: null, cash: null, other: null },
  offshore: null,
  annualCost: null,
  factSheetDate,
  factSheetUrl,
  returns: { y1: null, y3: null, y5: null, y10: null, si: null },
});

const pdf = (lastModified: string | null = '2026-12-14') => ({
  status: 200,
  contentType: 'application/pdf',
  lastModified: lastModified ? new Date(lastModified) : null,
});
const gone = { status: 404, contentType: 'text/html', lastModified: null };

async function setup(funds: FundInput[]) {
  const fake = createFakeFundStore();
  for (const f of funds) await fake.store.create(f, 'admin-1');
  const site = {
    page: vi.fn(async (_url: string) => `<a href="${NOVEMBER}">Nov 2026</a>`),
    head: vi.fn(async (_url: string): Promise<ReturnType<typeof pdf>> => pdf()),
  };
  const deps = { store: () => fake.store, site, now: () => NOW };
  return { fake, site, deps, run: () => runLinkRefresh(deps) };
}

describe('a sheet its manager lists', () => {
  it('moves to the address listed now, as a sheet not read yet, without asking for the file', async () => {
    const { fake, site, run } = await setup([fund(OCTOBER)]);
    await fake.store.recordCheck(fake.rows[0].id, {
      at: '2026-12-27T01:00:00.000Z',
      result: 'link_only',
      note: '',
    });
    expect(await run()).toEqual({ looked: 1, moved: 1, results: { ok: 1 } });
    expect(fake.rows[0]).toMatchObject({ factSheetUrl: NOVEMBER, factSheetCheck: null });
    expect(site.head).not.toHaveBeenCalled();
  });

  it('keeps the link of a fund with figures, and hands the new one to the refresh', async () => {
    const { fake, run } = await setup([fund(OCTOBER, '2026-10-31')]);
    await run();
    expect(fake.rows[0]).toMatchObject({ factSheetUrl: OCTOBER, newerSheetUrl: NOVEMBER });
  });

  it('keeps an address found earlier when it finds nothing newer', async () => {
    const { fake, run } = await setup([fund(FIXED, '2026-10-31')]);
    fake.rows[0].newerSheetUrl = 'https://example.com/found.pdf';
    await run();
    expect(fake.rows[0]).toMatchObject({
      factSheetUrl: FIXED,
      newerSheetUrl: 'https://example.com/found.pdf',
    });
  });

  it('reads the list once for all its funds', async () => {
    const { site, run } = await setup([fund(OCTOBER, null, 1), fund(NOVEMBER, null, 2)]);
    expect(await run()).toMatchObject({ looked: 2, moved: 1 });
    expect(site.page).toHaveBeenCalledTimes(1);
  });

  it('falls back to the month in the link when the list cannot be read', async () => {
    const { fake, site, run } = await setup([fund(OCTOBER)]);
    site.page.mockRejectedValue(new Error('503'));
    site.head.mockImplementation(async (url) => (url === NOVEMBER ? pdf() : gone));
    await run();
    expect(fake.rows[0].factSheetUrl).toBe(NOVEMBER);
  });
});

describe('a link that stays the same', () => {
  it.each([
    ['ok', pdf()],
    ['ok', pdf(null)],
    ['old', pdf('2026-07-15')],
    ['broken', gone],
    ['unknown', { status: 503, contentType: '', lastModified: null }],
  ])('is %s', async (result, head) => {
    const { fake, site, run } = await setup([fund(FIXED)]);
    site.head.mockResolvedValue(head);
    expect(await run()).toMatchObject({ moved: 0, results: { [result]: 1 } });
    expect(fake.rows[0]).toMatchObject({ factSheetUrl: FIXED, linkCheck: result });
  });

  it('is unknown behind a check for robots, and the site is not asked for the rest', async () => {
    const { site, run } = await setup(
      Array.from({ length: LOOK_AT_ONCE + 5 }, (_, n) => fund(FIXED, null, n)),
    );
    site.head.mockResolvedValue({ status: 200, contentType: 'text/html', lastModified: null });
    expect(await run()).toMatchObject({ results: { unknown: LOOK_AT_ONCE + 5 } });
    // Only those started before the first answer came.
    expect(site.head).toHaveBeenCalledTimes(LOOK_AT_ONCE);
  });

  it('is unknown when the site cannot be asked', async () => {
    const { fake, site, run } = await setup([fund(FIXED)]);
    site.head.mockRejectedValue(new Error('no'));
    await run();
    expect(fake.rows[0].linkCheck).toBe('unknown');
  });

  it('is looked at again after a week', async () => {
    const { deps, run } = await setup([fund(FIXED)]);
    await run();
    expect(await run()).toMatchObject({ looked: 0 });
    const later = { ...deps, now: () => new Date('2027-01-05T00:03:00Z') };
    expect(await runLinkRefresh(later)).toMatchObject({ looked: 1 });
  });
});

it('looks at no more than a batch a call, and starts nothing late', async () => {
  const many = Array.from({ length: LINK_BATCH + 5 }, (_, n) => fund(FIXED, null, n));
  const { deps, run } = await setup(many);
  expect(await run()).toMatchObject({ looked: LINK_BATCH });
  let time = 0;
  expect(await runLinkRefresh({ ...deps, clock: () => (time += 100_000) })).toMatchObject({
    looked: 0,
  });
});

it('does not ask about an address its site’s robots.txt closes', async () => {
  const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('asked'));
  const site = createLinkSite(async () => false);
  await expect(site.head(FIXED)).rejects.toThrow('asks programs not to');
  await expect(site.page('https://example.com/list')).rejects.toThrow('asks programs not to');
  expect(fetched).not.toHaveBeenCalled();
  fetched.mockRestore();
});
