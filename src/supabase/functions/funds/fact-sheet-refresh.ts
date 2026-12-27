/**
 * The monthly fact sheet refresh.
 *
 *   POST /funds/jobs/refresh-fact-sheets
 *        Called by pg_cron (`fund-fact-sheet-refresh`, migration
 *        ..._fund_fact_sheet_refresh) with the cron token and no session.
 *        Reads at most REFRESH_BATCH due funds and records what it did on
 *        each. Answers what it did, for the job's logs.
 *
 * A fund is due when it is not archived, has a link, its sheet is more than
 * a month old (or it has none), and the refresh has not looked at it for
 * RECHECK_AFTER_DAYS. A file that has not changed since is not read again. So each fund is read about once a month, as soon as
 * its manager publishes the new sheet. A call has 150 seconds, so a slow site
 * leaves the call's other funds to the next one (START_WITHIN_MS).
 *
 * Where the link names its month, the later months' files are tried first
 * (`dated-link.ts`), and the figures carry the link they were found at.
 *
 * Nothing it reads is saved to the fund. A reading that passes `checkReading`
 * (src/shared/funds/factSheet.ts) waits for the owner to approve it
 * (`draft-store.ts`), with whatever `unattendedProblems` finds odd beside it.
 * What the look came to is recorded on the fund:
 * - `waiting`: new figures were read and wait for approval;
 * - `current`: the sheet at the link is not newer than the library's;
 * - `held`: read, but a check failed (another fund's sheet, a mix that does
 *   not add up), so there is nothing to approve;
 * - `failed`: the sheet could not be fetched or read.
 *
 * An admin may edit or archive the fund while its sheet is being read. That
 * is settled when the figures are approved, against the fund as it is then
 * (`approvedFund`).
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import {
  checkReading,
  dayLabel,
  sheetIdentityProblems,
  unattendedProblems,
} from '../../../shared/funds/factSheet.ts';
import { sheetCutoff, type FactSheetCheck, type Fund } from '../../../shared/funds/fund.ts';
import {
  FactSheetError,
  SheetUnchangedError,
  type FactSheetRead,
  type ReadSheet,
} from './fact-sheet-reader.ts';
import { newerMonthLinks } from './dated-link.ts';
import type { DraftStore } from './draft-store.ts';
import type { DueFund, FundStore } from './fund-store.ts';
import { pool } from './pool.ts';

/**
 * Funds read per call, and at once. A read can take half a minute, and a call
 * has 150 seconds. With 36 calls a night, 2,000 funds take five nights.
 */
export const REFRESH_BATCH = 12;
export const READ_AT_ONCE = 4;
/** Past this far into a call, no further fund is started; it stays due. */
export const START_WITHIN_MS = 45_000;
/**
 * Past this far into a call, no further month's file is tried. The last one
 * tried and the link itself still fit: a download may take 20 seconds.
 */
export const TRY_MONTHS_WITHIN_MS = 75_000;
/** A sheet not yet newer is looked for again after this many days. */
export const RECHECK_AFTER_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

type ReadAt = Pick<FactSheetRead, 'reading' | 'hash'> & { url: string };

/** What a look came to, and the file it read, if it read one. */
interface Look {
  check: FactSheetCheck;
  hash?: string;
}

export interface RefreshDeps {
  store: () => FundStore;
  drafts: () => DraftStore;
  read: ReadSheet;
  now?: () => Date;
  /** Milliseconds, for how long a call has run. */
  clock?: () => number;
  warn?: (message: string, detail?: Record<string, unknown>) => void;
}

/** Which funds are due at `now`: sheets dated before a month ago, not looked at for three days. */
export function refreshWindow(now: Date): { sheetBefore: string; checkedBefore: string } {
  const monthAgo = sheetCutoff(now, 1);
  return {
    sheetBefore: monthAgo.toISOString().slice(0, 10),
    checkedBefore: new Date(now.getTime() - RECHECK_AFTER_DAYS * DAY_MS).toISOString(),
  };
}

/**
 * The fund's newest sheet: a later month's file where the link names its
 * month and there is one, else the sheet at the link itself.
 */
async function readNewest(
  fund: DueFund,
  read: ReadSheet,
  now: Date,
  elapsed: () => number,
): Promise<ReadAt> {
  const link = fund.factSheetUrl ?? '';
  let newest: ReadAt | undefined;
  for (const [index, url] of newerMonthLinks(link, now).entries()) {
    if (elapsed() > TRY_MONTHS_WITHIN_MS) break;
    // A guessed link may serve an earlier sheet. Keep it as a fallback
    // while there are still more recent months to check.
    const month = sheetCutoff(now, index).toISOString().slice(0, 7);
    if (newest?.reading.factSheetDate && newest.reading.factSheetDate.slice(0, 7) >= month) break;
    try {
      const { reading, hash } = await read(url, fund, fund.sheetHash);
      // A page that says "not found" politely gives no date.
      if (
        reading.factSheetDate &&
        reading.factSheetDate > (newest?.reading.factSheetDate ?? fund.factSheetDate ?? '')
      ) {
        newest = { reading, hash, url };
      }
    } catch (error) {
      // A guessed URL can return the old file, even with a matching hash.
      // Keep a previous hold, otherwise try the next month before giving up.
      if (error instanceof SheetUnchangedError && fund.factSheetCheck?.result === 'held')
        throw error;
      if (!(error instanceof FactSheetError)) throw error;
    }
  }
  if (newest) return newest;
  const { reading, hash } = await read(link, fund, fund.sheetHash);
  return { reading, hash, url: link };
}

/** The file is the one read last time, so what was wrong with it then still is. */
function unchanged(fund: Fund, at: string): FactSheetCheck {
  if (fund.factSheetCheck?.result === 'held') return { ...fund.factSheetCheck, at };
  return { at, result: 'current', note: 'The sheet at the link has not changed.' };
}

/**
 * Reads one fund's sheet and puts its figures up for approval if they pass.
 * Never throws for the sheet's sake.
 */
export async function refreshFund(
  fund: DueFund,
  deps: RefreshDeps,
  now: Date,
  elapsed: () => number,
): Promise<Look> {
  const at = now.toISOString();
  let read: ReadAt;
  try {
    read = await readNewest(fund, deps.read, now, elapsed);
  } catch (error) {
    if (error instanceof SheetUnchangedError) return { check: unchanged(fund, at) };
    if (error instanceof FactSheetError) {
      return { check: { at, result: 'failed', note: error.message } };
    }
    deps.warn?.('Fact sheet read failed', { fundId: fund.id, error: String(error) });
    return {
      check: {
        at,
        result: 'failed',
        note: 'The fact sheet could not be read. It will be tried again.',
      },
    };
  }
  const { hash } = read;

  const sheetDate = read.reading.factSheetDate;
  if (sheetDate && fund.factSheetDate && sheetDate <= fund.factSheetDate) {
    const problems = sheetIdentityProblems(fund, read.reading);
    if (problems.length) return { check: { at, result: 'held', note: problems.join(' ') }, hash };
    const note = `The sheet at the link is still the one dated ${dayLabel(sheetDate)}.`;
    return { check: { at, result: 'current', note }, hash };
  }

  const checked = checkReading(fund, read.reading, now);
  if (!checked.input) {
    return { check: { at, result: 'held', note: checked.problems.join(' ') }, hash };
  }
  const input = { ...checked.input, factSheetUrl: read.url };
  const problems = [...checked.notes, ...unattendedProblems(fund, input)];
  const outcome = await deps.drafts().propose({
    fundId: fund.id,
    input,
    problems,
    source: 'sheet',
    linkWas: fund.factSheetUrl,
    userId: null,
  });
  if (outcome === 'current') {
    return {
      check: { at, result: 'current', note: 'The library has already reviewed these figures.' },
      hash,
    };
  }
  if (outcome === 'pending') {
    return {
      check: { at, result: 'waiting', note: 'These or newer figures are awaiting approval.' },
      hash,
    };
  }
  const note = [
    `The figures dated ${dayLabel(input.factSheetDate ?? '')} are waiting for approval.`,
    ...problems,
  ].join(' ');
  return { check: { at, result: 'waiting', note }, hash };
}

export interface RefreshRun {
  checked: number;
  outcomes: Array<{ id: string; result: FactSheetCheck['result'] }>;
}

/** One scheduled call: the due funds, oldest look first, each recorded. */
export async function runRefresh(deps: RefreshDeps): Promise<RefreshRun> {
  const now = (deps.now ?? (() => new Date()))();
  const clock = deps.clock ?? Date.now;
  const started = clock();
  const elapsed = () => clock() - started;
  const due = await deps.store().dueForCheck({ ...refreshWindow(now), limit: REFRESH_BATCH });
  const look = async (fund: DueFund) => {
    let check: FactSheetCheck;
    let hash: string | undefined;
    try {
      ({ check, hash } = await refreshFund(fund, deps, now, elapsed));
    } catch (error) {
      deps.warn?.('Fact sheet refresh failed', { fundId: fund.id, error: String(error) });
      check = {
        at: now.toISOString(),
        result: 'failed',
        note: 'The figures could not be saved. It will be tried again.',
      };
    }
    const file = hash ? { hash, fundUpdatedAt: fund.updatedAt } : undefined;
    await deps.store().recordCheck(fund.id, check, file);
    return { id: fund.id, result: check.result };
  };
  const outcomes = await pool(due, READ_AT_ONCE, look, () => elapsed() <= START_WITHIN_MS);
  return { checked: outcomes.length, outcomes };
}

export function registerRefreshJob(app: Hono, cronGuard: MiddlewareHandler, deps: RefreshDeps) {
  app.post('/funds/jobs/refresh-fact-sheets', cronGuard, async (c) =>
    c.json(await runRefresh(deps)),
  );
}
