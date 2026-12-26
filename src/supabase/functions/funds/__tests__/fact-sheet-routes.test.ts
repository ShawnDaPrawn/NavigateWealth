/**
 * POST /funds/library/:id/read-fact-sheet: who may ask, what it answers, and
 * that it changes nothing. The reader is injected; the checks are real.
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

import { createFundsApp } from '../app';
import { FactSheetError } from '../fact-sheet-reader';
import { createFakeFundStore } from './fakes';

const signedIn: MiddlewareHandler = async (c, next) => {
  c.set('userId', 'admin-1');
  c.set('user', { id: 'admin-1' });
  await next();
};
const allow: MiddlewareHandler = async (_c, next) => next();
const refuseNonAdmin: MiddlewareHandler = async (c) =>
  c.json({ error: 'Admin access required', code: 'FORBIDDEN_ADMIN' }, 403);
const limited: MiddlewareHandler = async (c) => c.json({ error: 'Slow down' }, 429);

const READING = {
  fundName: 'Allan Gray Balanced Fund',
  factSheetDate: '2026-11-30',
  isin: null,
  shareClass: null,
  currency: 'ZAR',
  inceptionDate: null,
  mix: { equity: 62, bonds: 18, property: 3, cash: 9, other: 8 },
  offshore: 29,
  annualCost: 1.42,
  returns: { y1: 14.2, y3: 11.8, y5: 9.6, y10: null, si: null },
};

const FUND = {
  name: 'Allan Gray Balanced Fund',
  manager: 'Allan Gray',
  asisaCategory: 'SA Multi-Asset High Equity',
  isin: null,
  shareClass: null,
  currency: 'ZAR',
  inceptionDate: null,
  mix: { equity: 60, bonds: 20, property: 3, cash: 9, other: 8 },
  offshore: 28,
  annualCost: 1.4,
  factSheetDate: '2026-10-31',
  factSheetUrl: 'https://example.com/balanced.pdf',
  returns: { y1: 12, y3: 10, y5: 9, y10: null, si: null },
};

async function setup(
  options: { admin?: boolean; aiLimit?: MiddlewareHandler; link?: string | null } = {},
) {
  const fake = createFakeFundStore();
  const fund = await fake.store.create(
    { ...FUND, factSheetUrl: options.link === undefined ? FUND.factSheetUrl : options.link },
    'admin-1',
  );
  const read = vi.fn(async (url: string) => ({
    reading: READING,
    sourceUrl: url,
    model: 'model-under-test',
    hash: 'h1',
  }));
  const update = vi.spyOn(fake.store, 'update');
  const app = createFundsApp({
    guard: signedIn,
    adminGuard: options.admin === false ? refuseNonAdmin : allow,
    store: () => fake.store,
    readFactSheet: read,
    aiLimit: options.aiLimit ?? allow,
  });
  const post = (id = fund.id) =>
    app.request(`/funds/library/${id}/read-fact-sheet`, { method: 'POST' });
  return { post, read, update, fund };
}

describe('POST /funds/library/:id/read-fact-sheet', () => {
  it('reads the fund’s linked sheet and answers the checked figures, saving nothing', async () => {
    const { post, read, update } = await setup();
    const res = await post();
    expect(res.status).toBe(200);
    expect(read).toHaveBeenCalledWith(
      'https://example.com/balanced.pdf',
      // The class to read the sheet for goes with the link.
      expect.objectContaining({ isin: null, shareClass: null }),
    );
    const body = await res.json();
    expect(body).toMatchObject({
      reading: READING,
      sourceUrl: 'https://example.com/balanced.pdf',
      problems: [],
      input: {
        name: 'Allan Gray Balanced Fund',
        factSheetDate: '2026-11-30',
        annualCost: 1.42,
        returns: READING.returns,
      },
    });
    expect(update).not.toHaveBeenCalled();
  });

  it('answers the problems, and no fund to save, when a check fails', async () => {
    const { post, read } = await setup();
    read.mockResolvedValueOnce({
      reading: { ...READING, factSheetDate: '2026-10-31' },
      sourceUrl: 'x',
      model: 'm',
      hash: 'h1',
    });
    const body = await (await post()).json();
    expect(body.input).toBeNull();
    expect(body.problems).toEqual(['The library already has the fact sheet dated 31 Oct 2026.']);
  });

  it('explains a sheet that cannot be read', async () => {
    const { post, read } = await setup();
    read.mockRejectedValueOnce(new FactSheetError('The site answered 404 Not Found.'));
    const res = await post();
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error: 'The site answered 404 Not Found.',
      code: 'FACT_SHEET_UNREADABLE',
    });
  });

  it('asks for a link first, and answers 404 for a fund it does not have', async () => {
    const noLink = await setup({ link: null });
    const res = await noLink.post();
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('NO_FACT_SHEET_LINK');
    expect(noLink.read).not.toHaveBeenCalled();

    const { post } = await setup();
    expect((await post('00000000-0000-4000-8000-999999999999')).status).toBe(404);
    expect((await post('not-a-uuid')).status).toBe(404);
  });

  it('is for admins only, and metered before the model is asked', async () => {
    const notAdmin = await setup({ admin: false });
    expect((await notAdmin.post()).status).toBe(403);
    expect(notAdmin.read).not.toHaveBeenCalled();

    const overLimit = await setup({ aiLimit: limited });
    expect((await overLimit.post()).status).toBe(429);
    expect(overLimit.read).not.toHaveBeenCalled();
  });
});
