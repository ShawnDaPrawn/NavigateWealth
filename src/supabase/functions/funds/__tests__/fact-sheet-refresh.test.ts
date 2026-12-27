/**
 * The monthly fact sheet refresh: which funds it reads, what it puts up for
 * approval, what it cannot use, and who may run it. The reader is
 * injected; the checks are real.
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

import type { FactSheetReading } from '../../../../shared/funds/factSheet';
import { isFactSheetStale, type FundInput } from '../../../../shared/funds/fund';
import { createFundsApp } from '../app';
import { FactSheetError, SheetUnchangedError } from '../fact-sheet-reader';
import { READ_AT_ONCE, REFRESH_BATCH, refreshWindow, runRefresh } from '../fact-sheet-refresh';
import { createFakeFundStore } from './fakes';

const NOW = new Date('2026-12-16T01:47:00Z');

const FUND: FundInput = {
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

const READING: FactSheetReading = {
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

async function setup(reading: Partial<FactSheetReading> | Error = {}, funds: FundInput[] = [FUND]) {
  const fake = createFakeFundStore();
  for (const f of funds) await fake.store.create(f, 'admin-1');
  const read = vi.fn(async (url: string) => {
    if (reading instanceof Error) throw reading;
    return {
      reading: { ...READING, ...reading },
      sourceUrl: url,
      model: 'model-under-test',
      hash: 'h1',
    };
  });
  const deps = {
    store: () => fake.store,
    drafts: () => fake.drafts,
    read,
    now: () => NOW,
  };
  return { fake, read, deps };
}

describe('refreshWindow', () => {
  it('clamps the cutoffs to the last day of the shorter month', () => {
    expect(refreshWindow(new Date('2026-03-31T01:47:00Z')).sheetBefore).toBe('2026-02-28');
    expect(refreshWindow(new Date('2024-03-31T01:47:00Z')).sheetBefore).toBe('2024-02-29');
    expect(isFactSheetStale('2026-03-01', new Date('2026-08-31T01:47:00Z'))).toBe(false);
  });

  it('is due when the sheet is from before a month ago and the last look was over three days ago', () => {
    expect(refreshWindow(NOW)).toEqual({
      sheetBefore: '2026-11-16',
      checkedBefore: '2026-12-13T01:47:00.000Z',
    });
  });
});

describe('a link that names its month', () => {
  const OCTOBER = 'https://example.com/AGBF%20-%202026-10.pdf';
  const NOVEMBER = 'https://example.com/AGBF%20-%202026-11.pdf';

  it('finds the new month’s sheet and puts its link up with the figures', async () => {
    const { fake, read, deps } = await setup({}, [{ ...FUND, factSheetUrl: OCTOBER }]);
    read.mockImplementation(async (url: string) => {
      if (url !== NOVEMBER) throw new FactSheetError('That address answered 404.');
      return { reading: READING, sourceUrl: url, model: 'model-under-test', hash: 'h1' };
    });
    expect((await runRefresh(deps)).outcomes[0].result).toBe('waiting');
    const [draft] = await fake.drafts.open();
    expect(draft.input).toMatchObject({ factSheetDate: '2026-11-30', factSheetUrl: NOVEMBER });
    expect(draft.fund.factSheetUrl).toBe(OCTOBER);
  });

  it.each(['old', 'unchanged'])(
    'keeps searching after a guessed URL returns an %s file',
    async (mode) => {
      const { fake, read, deps } = await setup({}, [{ ...FUND, factSheetUrl: OCTOBER }]);
      read.mockImplementation(async (url) => {
        if (url !== NOVEMBER && mode === 'unchanged') throw new SheetUnchangedError();
        const reading =
          url === NOVEMBER ? READING : { ...READING, factSheetDate: FUND.factSheetDate };
        return { reading, sourceUrl: url, model: 'm', hash: 'h1' };
      });
      await runRefresh(deps);
      expect((await fake.drafts.open())[0].input.factSheetUrl).toBe(NOVEMBER);
    },
  );

  it.each([true, false])(
    'checks past an outdated fallback with November available = %s',
    async (available) => {
      const september = 'https://example.com/AGBF%20-%202026-09.pdf';
      const december = 'https://example.com/AGBF%20-%202026-12.pdf';
      const { fake, read, deps } = await setup({}, [
        { ...FUND, factSheetUrl: september, factSheetDate: '2026-09-30' },
      ]);
      read.mockImplementation(async (url) => {
        if (url === NOVEMBER && !available) throw new FactSheetError('That address answered 404.');
        const reading = url === NOVEMBER ? READING : { ...READING, factSheetDate: '2026-10-31' };
        return { reading, sourceUrl: url, model: 'm', hash: 'h1' };
      });
      await runRefresh(deps);
      expect(read.mock.calls.map(([url]) => url)).toEqual([december, NOVEMBER]);
      expect((await fake.drafts.open())[0].input).toMatchObject({
        factSheetDate: available ? '2026-11-30' : '2026-10-31',
        factSheetUrl: available ? NOVEMBER : december,
      });
    },
  );

  it('is still on the old sheet when no newer month is there yet', async () => {
    const { fake, read, deps } = await setup({}, [{ ...FUND, factSheetUrl: OCTOBER }]);
    read.mockImplementation(async (url: string) => {
      const factSheetDate = url === OCTOBER ? '2026-10-31' : null;
      return { reading: { ...READING, factSheetDate }, sourceUrl: url, model: 'm', hash: 'h1' };
    });
    expect((await runRefresh(deps)).outcomes[0].result).toBe('current');
    expect(await fake.drafts.open()).toEqual([]);
  });

  it('stops at a newer month’s sheet it has read before, and keeps what it was held for', async () => {
    const { fake, read, deps } = await setup({ fundName: 'Coronation Top 20 Fund' }, [
      { ...FUND, factSheetUrl: OCTOBER },
    ]);
    await runRefresh(deps);
    const { note } = fake.rows[0].factSheetCheck!;
    read.mockImplementation(async (url: string) => {
      if (url === NOVEMBER) throw new SheetUnchangedError();
      if (url !== OCTOBER) throw new FactSheetError('That address answered 404.');
      const reading = { ...READING, factSheetDate: '2026-10-31' };
      return { reading, sourceUrl: url, model: 'm', hash: 'h0' };
    });
    await runRefresh({ ...deps, now: () => new Date('2026-12-20T01:47:00Z') });
    expect(fake.rows[0].factSheetCheck).toMatchObject({ result: 'held', note });
    expect(fake.rows[0].sheetHash).toBe('h1');
  });

  it('keeps a site that does not answer within the time one call has', async () => {
    const JULY = 'https://example.com/AGBF%20-%202026-07.pdf';
    const slow = { ...FUND, factSheetUrl: JULY };
    const { read, deps } = await setup({}, [slow]);
    let ms = 0;
    read.mockImplementation(async () => {
      ms += 20_000;
      throw new FactSheetError('That address did not answer.');
    });
    // Already half a minute in when this fund is started.
    const clock = vi.fn(() => ms + 30_000).mockReturnValueOnce(0);
    await runRefresh({ ...deps, clock });
    expect(read).toHaveBeenCalledTimes(4);
    expect(read).toHaveBeenLastCalledWith(JULY, expect.anything(), null);
  });
});

describe('runRefresh', () => {
  it('puts a newer sheet up for approval, and leaves the fund as it is', async () => {
    const { fake, deps } = await setup();
    const run = await runRefresh(deps);

    const row = fake.rows[0];
    expect(run).toEqual({ checked: 1, outcomes: [{ id: row.id, result: 'waiting' }] });
    // The owner decides: nothing reaches the fund, so nothing reaches a client.
    expect(row).toMatchObject({ factSheetDate: '2026-10-31', annualCost: 1.4 });
    expect(fake.proposed).toMatchObject([
      {
        fundId: row.id,
        source: 'sheet',
        problems: [],
        userId: null,
        input: { factSheetDate: '2026-11-30', annualCost: 1.42, returns: { y1: 14.2 } },
      },
    ]);
    expect(row.factSheetCheck).toEqual({
      at: NOW.toISOString(),
      result: 'waiting',
      note: 'The figures dated 30 Nov 2026 are waiting for approval.',
    });
  });

  it('does not read a sheet again while its figures wait', async () => {
    const { deps, read } = await setup();
    await runRefresh(deps);
    const weekLater = { ...deps, now: () => new Date('2026-12-23T01:47:00Z') };
    expect((await runRefresh(weekLater)).checked).toBe(0);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('records "current" and saves nothing when the sheet at the link is not newer', async () => {
    const { fake, deps } = await setup({ factSheetDate: '2026-10-31' });
    await runRefresh(deps);

    expect(fake.proposed).toHaveLength(0);
    expect(fake.rows[0].factSheetCheck).toMatchObject({
      result: 'current',
      note: 'The sheet at the link is still the one dated 31 Oct 2026.',
    });
  });

  it('checks identity even when the date is unchanged', async () => {
    const { fake, deps } = await setup(
      { factSheetDate: FUND.factSheetDate, isin: 'ZAE000004412' },
      [{ ...FUND, isin: 'ZAE000001012' }],
    );
    expect((await runRefresh(deps)).outcomes[0].result).toBe('held');
    expect(fake.rows[0].factSheetCheck?.note).toMatch(/ISIN/);
  });

  it('does not queue dismissed figures again when the file is reissued', async () => {
    const { fake, deps } = await setup();
    await runRefresh(deps);
    await fake.drafts.dismiss(fake.proposed[0].id, 'owner-1');
    const later = { ...deps, now: () => new Date('2027-01-05T01:47:00Z') };
    expect((await runRefresh(later)).outcomes[0].result).toBe('current');
    expect(await fake.drafts.open()).toEqual([]);
  });

  it('holds a reading of another fund for an admin', async () => {
    const { fake, deps } = await setup({ fundName: 'Coronation Top 20 Fund' });
    await runRefresh(deps);

    expect(fake.proposed).toHaveLength(0);
    expect(fake.rows[0].factSheetCheck?.result).toBe('held');
    expect(fake.rows[0].factSheetCheck?.note).toMatch(/Coronation Top 20/);
  });

  it('says what looks wrong with figures that jump or drop out', async () => {
    const { fake, deps } = await setup({
      annualCost: 2.1,
      returns: { y1: 14.2, y3: null, y5: 9.6, y10: null, si: null },
    });
    await runRefresh(deps);

    const problems = [
      'The fact sheet gave no 3 years return; the library has 10%.',
      'The annual cost moved from 1.4% to 2.1%.',
    ];
    expect(fake.proposed[0].problems).toEqual(problems);
    expect(fake.rows[0].factSheetCheck).toMatchObject({
      result: 'waiting',
      note: `The figures dated 30 Nov 2026 are waiting for approval. ${problems.join(' ')}`,
    });
  });

  it('puts the returns up for approval, marked, when the asset mix does not add up', async () => {
    const { fake, deps } = await setup({
      mix: { equity: 62, bonds: 18, property: 3, cash: 9, other: null },
    });
    await runRefresh(deps);
    expect(fake.proposed[0].input).toMatchObject({
      annualCost: 1.42,
      mix: { equity: 60, other: 8 },
    });
    expect(fake.proposed[0].problems).toEqual([expect.stringMatching(/92%.*not changed/)]);
  });

  it("records the reader's own words when the sheet cannot be read", async () => {
    const { fake, deps } = await setup(new FactSheetError('The fact sheet link did not answer.'));
    await runRefresh(deps);

    expect(fake.rows[0].factSheetCheck).toMatchObject({
      result: 'failed',
      note: 'The fact sheet link did not answer.',
    });
  });

  it('does not repeat an unexpected error to the admin', async () => {
    const { fake, deps } = await setup(new Error('socket hang up at 10.0.0.1'));
    await runRefresh(deps);

    expect(fake.rows[0].factSheetCheck).toMatchObject({
      result: 'failed',
      note: 'The fact sheet could not be read. It will be tried again.',
    });
  });

  it('records a failure when saving throws, and goes on to the next fund', async () => {
    const second = {
      ...FUND,
      name: 'Coronation Balanced Plus Fund',
      factSheetUrl: 'https://example.com/cbp.pdf',
    };
    const { fake, deps, read } = await setup({}, [FUND, second]);
    read.mockImplementation(async (url: string) => ({
      reading: {
        ...READING,
        fundName: url.includes('cbp') ? second.name : FUND.name,
      },
      sourceUrl: url,
      model: 'model-under-test',
    }));
    vi.spyOn(fake.drafts, 'propose').mockRejectedValueOnce(new Error('connection reset'));
    const run = await runRefresh(deps);

    expect(run.outcomes.map((o) => o.result)).toEqual(['failed', 'waiting']);
    expect(fake.rows[0].factSheetCheck?.note).toBe(
      'The figures could not be saved. It will be tried again.',
    );
  });

  it('skips funds with no link, archived funds, recent sheets and recent looks', async () => {
    const { fake, deps, read } = await setup({}, [
      { ...FUND, name: 'No Link Fund', factSheetUrl: null },
      { ...FUND, name: 'Recent Sheet Fund', factSheetDate: '2026-11-30' },
      { ...FUND, name: 'Archived Fund' },
      { ...FUND, name: 'Looked At Fund' },
    ]);
    fake.rows[2].archived = true;
    fake.rows[3].factSheetCheck = { at: '2026-12-14T01:47:00.000Z', result: 'current', note: '' };

    expect(await runRefresh(deps)).toEqual({ checked: 0, outcomes: [] });
    expect(read).not.toHaveBeenCalled();
  });

  it(`reads at most ${REFRESH_BATCH} funds a call, never-looked-at first`, async () => {
    const funds = Array.from({ length: REFRESH_BATCH + 1 }, (_, n) => ({
      ...FUND,
      name: `Fund ${n} Balanced`,
    }));
    const { fake, deps } = await setup(new FactSheetError('Not yet.'), funds);
    fake.rows[0].factSheetCheck = { at: '2026-11-01T01:47:00.000Z', result: 'failed', note: '' };

    const run = await runRefresh(deps);
    expect(run.checked).toBe(REFRESH_BATCH);
    expect(run.outcomes.map((o) => o.id)).not.toContain(fake.rows[0].id);
  });
});

describe('a large library', () => {
  const many = Array.from({ length: 10 }, (_, n) => ({ ...FUND, name: `Fund ${n} Balanced` }));

  it('reads a few at once, and starts no more once the call has run a while', async () => {
    const { fake, read, deps } = await setup({}, many);
    let ms = 0;
    let open = 0;
    let most = 0;
    read.mockImplementation(async () => {
      open += 1;
      most = Math.max(most, open);
      await Promise.resolve();
      open -= 1;
      ms += 12_000;
      throw new FactSheetError('Not yet.');
    });
    const run = await runRefresh({ ...deps, clock: () => ms });
    expect(most).toBe(READ_AT_ONCE);
    expect(run.checked).toBeLessThan(many.length);
    // The rest were not looked at, so the next call takes them.
    expect(fake.rows.filter((row) => row.factSheetCheck)).toHaveLength(run.checked);
  });

  it('passes on the file read last time, and leaves an unchanged one', async () => {
    const { fake, read, deps } = await setup({ factSheetDate: '2026-10-31' });
    await runRefresh(deps);
    expect(fake.rows[0].sheetHash).toBe('h1');

    read.mockRejectedValue(new SheetUnchangedError());
    const later = { ...deps, now: () => new Date('2026-12-20T01:47:00Z') };
    await runRefresh(later);
    expect(read).toHaveBeenLastCalledWith(FUND.factSheetUrl, expect.anything(), 'h1');
    expect(fake.rows[0].factSheetCheck).toEqual({
      at: '2026-12-20T01:47:00.000Z',
      result: 'current',
      note: 'The sheet at the link has not changed.',
    });
  });

  it('reads a sheet again when the fund was corrected while it was read', async () => {
    const { fake, read, deps } = await setup();
    read.mockImplementation(async (url: string) => {
      fake.rows[0].updatedAt = 'corrected';
      return { reading: READING, sourceUrl: url, model: 'm', hash: 'h1' };
    });
    await runRefresh(deps);
    expect(fake.rows[0].factSheetCheck).toBeTruthy();
    expect(fake.rows[0].sheetHash ?? null).toBeNull();
  });

  it('still says what an unchanged sheet was held for', async () => {
    const { fake, read, deps } = await setup({ fundName: 'Coronation Top 20 Fund' });
    await runRefresh(deps);
    const { note } = fake.rows[0].factSheetCheck!;
    read.mockRejectedValue(new SheetUnchangedError());
    await runRefresh({ ...deps, now: () => new Date('2026-12-20T01:47:00Z') });
    expect(fake.rows[0].factSheetCheck).toMatchObject({ result: 'held', note });
  });
});

describe('POST /funds/jobs/refresh-fact-sheets', () => {
  const refuse: MiddlewareHandler = async (c) => c.json({ error: 'Unauthorized' }, 401);
  const allow: MiddlewareHandler = async (_c, next) => next();
  const noSession: MiddlewareHandler = async (c) => c.json({ error: 'Sign in' }, 401);

  it('runs with the cron token and no session', async () => {
    const { fake, read } = await setup();
    const app = createFundsApp({
      guard: noSession,
      cronGuard: allow,
      store: () => fake.store,
      drafts: () => fake.drafts,
      readFactSheet: read,
      now: () => NOW,
    });
    const res = await app.request('/funds/jobs/refresh-fact-sheets', { method: 'POST' });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      checked: 1,
      outcomes: [{ id: fake.rows[0].id, result: 'waiting' }],
    });
  });

  it('refuses a caller without the cron token, signed in or not', async () => {
    const { fake, read } = await setup();
    const app = createFundsApp({
      guard: allow,
      adminGuard: allow,
      cronGuard: refuse,
      store: () => fake.store,
      readFactSheet: read,
    });
    const res = await app.request('/funds/jobs/refresh-fact-sheets', { method: 'POST' });

    expect(res.status).toBe(401);
    expect(read).not.toHaveBeenCalled();
    expect(fake.rows[0].factSheetCheck).toBeNull();
  });
});
