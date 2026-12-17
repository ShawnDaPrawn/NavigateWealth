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
 * RECHECK_AFTER_DAYS. So each fund is read about once a month, as soon as
 * its manager publishes the new sheet.
 *
 * Each reading is saved only when `checkReading` and `unattendedProblems`
 * (src/shared/funds/factSheet.ts) both pass; the owner asked for the figures
 * to update without anyone typing them in. Anything else is recorded on the
 * fund for an admin, who can read the sheet from the fund's form:
 * - `current`: the sheet at the link is not newer than the library's;
 * - `held`: read, but a check failed (another fund's sheet, a figure dropped,
 *   a cost or mix that jumps);
 * - `failed`: the sheet could not be fetched or read.
 *
 * A save is made only over the fund as it was selected (`saveReading`). If an
 * admin edits or archives the fund while its sheet is being read, nothing is
 * saved or recorded: the run reports it `skipped`, and the fund, if it is
 * still due, is read again on the next hourly run against what the admin
 * saved.
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import { checkReading, dayLabel, unattendedProblems } from '../../../shared/funds/factSheet.ts';
import type { FactSheetCheck, Fund } from '../../../shared/funds/fund.ts';
import { FactSheetError, type FactSheetRead } from './fact-sheet-reader.ts';
import type { FundStore } from './fund-store.ts';

/** Funds read per call. A read can take half a minute, and a call has 150 seconds. */
export const REFRESH_BATCH = 3;
/** A sheet not yet newer is looked for again after this many days. */
export const RECHECK_AFTER_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RefreshDeps {
  store: () => FundStore;
  read: (url: string) => Promise<FactSheetRead>;
  now?: () => Date;
  warn?: (message: string, detail?: Record<string, unknown>) => void;
}

/** Which funds are due at `now`: sheets dated before a month ago, not looked at for three days. */
export function refreshWindow(now: Date): { sheetBefore: string; checkedBefore: string } {
  const monthAgo = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, now.getUTCDate()),
  );
  return {
    sheetBefore: monthAgo.toISOString().slice(0, 10),
    checkedBefore: new Date(now.getTime() - RECHECK_AFTER_DAYS * DAY_MS).toISOString(),
  };
}

/**
 * Reads one fund's sheet and saves it if every check passes. Null when the
 * fund changed while its sheet was read, so nothing was saved and nothing
 * should be recorded. Never throws for the sheet's sake.
 */
export async function refreshFund(
  fund: Fund,
  deps: RefreshDeps,
  now: Date,
): Promise<FactSheetCheck | null> {
  const at = now.toISOString();
  let read: FactSheetRead;
  try {
    read = await deps.read(fund.factSheetUrl ?? '');
  } catch (error) {
    if (error instanceof FactSheetError) return { at, result: 'failed', note: error.message };
    deps.warn?.('Fact sheet read failed', { fundId: fund.id, error: String(error) });
    return {
      at,
      result: 'failed',
      note: 'The fact sheet could not be read. It will be tried again.',
    };
  }

  const sheetDate = read.reading.factSheetDate;
  if (sheetDate && fund.factSheetDate && sheetDate <= fund.factSheetDate) {
    return {
      at,
      result: 'current',
      note: `The sheet at the link is still the one dated ${dayLabel(sheetDate)}.`,
    };
  }

  const checked = checkReading(fund, read.reading, now);
  if (!checked.input) return { at, result: 'held', note: checked.problems.join(' ') };
  const held = unattendedProblems(fund, checked.input);
  if (held.length > 0) {
    return { at, result: 'held', note: `Left for an admin to check: ${held.join(' ')}` };
  }

  const saved = await deps.store().saveReading(fund.id, checked.input, fund.updatedAt);
  if (!saved) return null;
  return {
    at,
    result: 'updated',
    note: `Saved the figures from the fact sheet dated ${dayLabel(checked.input.factSheetDate ?? '')}.`,
  };
}

export interface RefreshRun {
  checked: number;
  /** `skipped`: the fund changed while its sheet was read; nothing saved or recorded. */
  outcomes: Array<{ id: string; result: FactSheetCheck['result'] | 'skipped' }>;
}

/** One scheduled call: the due funds, oldest look first, each recorded. */
export async function runRefresh(deps: RefreshDeps): Promise<RefreshRun> {
  const now = (deps.now ?? (() => new Date()))();
  const due = await deps.store().dueForCheck({ ...refreshWindow(now), limit: REFRESH_BATCH });
  const outcomes: RefreshRun['outcomes'] = [];
  for (const fund of due) {
    let check: FactSheetCheck | null;
    try {
      check = await refreshFund(fund, deps, now);
    } catch (error) {
      deps.warn?.('Fact sheet refresh failed', { fundId: fund.id, error: String(error) });
      check = {
        at: now.toISOString(),
        result: 'failed',
        note: 'The figures could not be saved. It will be tried again.',
      };
    }
    if (!check) {
      outcomes.push({ id: fund.id, result: 'skipped' });
      continue;
    }
    await deps.store().recordCheck(fund.id, check);
    outcomes.push({ id: fund.id, result: check.result });
  }
  return { checked: outcomes.length, outcomes };
}

export function registerRefreshJob(app: Hono, cronGuard: MiddlewareHandler, deps: RefreshDeps) {
  app.post('/funds/jobs/refresh-fact-sheets', cronGuard, async (c) =>
    c.json(await runRefresh(deps)),
  );
}
