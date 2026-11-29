/**
 * Re-screening everyone after a screening list changes, and the history of
 * every such pass.
 *
 * A pass is one list version against every client and staff member. It is
 * started either by the nightly job (`scheduled`) or by a staff member from the
 * Screening lists page (`manual`, where the browser pages through the people).
 * Both leave a row in `compliance:screening-run:`, so the page can say when
 * everyone was last screened against each list, and against which version.
 *
 * THE TIME BUDGET
 * Comparing names is CPU work: measured on 2026-11-29, 200 people against
 * 1,000 list entries (each with two aliases) cost 2.3 to 3 seconds of CPU.
 * An edge function request has about 2 seconds, so a scheduled call screens a
 * bounded slice (`RESCREEN_PAIR_BUDGET` person-entry pairs, roughly half a
 * second), saves where it stopped on the run, and the next call carries on.
 * The schedule repeats the call through the night until every list is done.
 */

import type { NightlySummary, RescreenRun } from '../../../shared/compliance/stored.ts';
import type { Actor } from './compliance-config-service.ts';
import { getList, getLists, screenBatch } from './compliance-screening-service.ts';
import { loadScreeningSubjects, type ServerSubject } from './compliance-screening-subjects.ts';
import { APIError, NotFoundError } from './error.middleware.ts';
import { screeningRuns } from './repositories/compliance-repository.ts';

/** People multiplied by list entries one scheduled call may compare. */
export const RESCREEN_PAIR_BUDGET = 40_000;
/** `screenBatch` takes at most this many people at once. */
const MAX_PEOPLE_PER_CALL = 200;
/** A manual run that has not reported for this long is shown as not finished. */
const MANUAL_RUN_STALE_MS = 2 * 60 * 60 * 1000;
const KEEP_RUNS = 200;

const now = () => new Date().toISOString();

async function allRuns(): Promise<RescreenRun[]> {
  return (await screeningRuns.listAll('compliance screening run history')).filter(Boolean);
}

/** Recent runs, newest first. A manual run that went quiet is shown as stopped. */
export async function listRuns(limit = 60): Promise<RescreenRun[]> {
  const runs = await allRuns();
  return runs
    .map(({ cursor: _cursor, ...run }) =>
      run.trigger === 'manual' &&
      run.status === 'running' &&
      Date.now() - new Date(run.startedAt).getTime() > MANUAL_RUN_STALE_MS
        ? { ...run, status: 'stopped' as const }
        : run,
    )
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, limit);
}

async function prune(runs: RescreenRun[]): Promise<void> {
  if (runs.length <= KEEP_RUNS + 50) return;
  const oldest = [...runs]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(KEEP_RUNS)
    .map((r) => r.id);
  for (let at = 0; at < oldest.length; at += 50) {
    await screeningRuns.removeMany(oldest.slice(at, at + 50));
  }
}

// ── Runs a staff member starts from the browser ──────────────────────────────

export async function startManualRun(
  listId: string,
  total: number,
  actor: Actor,
): Promise<RescreenRun> {
  const list = await getList(listId);
  const run: RescreenRun = {
    id: crypto.randomUUID(),
    listId: list.id,
    listName: list.name,
    versionDate: list.versionDate,
    versionKey: list.versionKey,
    startedAt: now(),
    finishedAt: '',
    status: 'running',
    screened: 0,
    total,
    alerts: 0,
    trigger: 'manual',
    startedBy: actor.name,
  };
  await screeningRuns.put(run.id, run);
  await prune(await allRuns());
  return run;
}

/** Add one screened page to a manual run. A run that is unknown or over is left alone. */
export async function recordManualBatch(
  runId: string,
  listId: string,
  screened: number,
  alerts: number,
): Promise<void> {
  const run = await screeningRuns.get(runId);
  if (!run || run.trigger !== 'manual' || run.status !== 'running' || run.listId !== listId) return;
  await screeningRuns.put(runId, {
    ...run,
    screened: run.screened + screened,
    alerts: run.alerts + alerts,
  });
}

/**
 * Close a manual run. It counts as complete only when it was not stopped, it
 * reached everyone it set out to screen, and the list did not change under it.
 */
export async function finishManualRun(runId: string, cancelled: boolean): Promise<RescreenRun> {
  const run = await screeningRuns.get(runId);
  if (!run || run.trigger !== 'manual') throw new NotFoundError('Screening run not found');
  if (run.status !== 'running') {
    throw new APIError('This screening run is already closed.', 409, 'RUN_CLOSED');
  }
  const list = await getList(run.listId).catch(() => null);
  // The browser says how many people it meant to screen. That only counts as
  // "everyone" when it is at least as many as the server can see: a browser
  // that failed to load clients or staff would otherwise mark the list done
  // and stop the scheduled pass from ever checking the people it left out.
  const population = cancelled ? 0 : (await loadScreeningSubjects()).length;
  const complete =
    !cancelled &&
    run.screened >= run.total &&
    run.screened >= population &&
    list?.versionKey === run.versionKey;
  const next: RescreenRun = {
    ...run,
    status: complete ? 'completed' : 'stopped',
    finishedAt: now(),
  };
  await screeningRuns.put(runId, next);
  return next;
}

// ── The scheduled pass ───────────────────────────────────────────────────────

/**
 * Screen the next slice of people against every list whose current version has
 * no completed run. Safe to call as often as you like: a finished list is
 * skipped, a part-way list carries on after the last person screened, and a
 * possible match is never raised twice.
 */
export async function rescreenSlice(
  budget = RESCREEN_PAIR_BUDGET,
): Promise<NightlySummary['rescreen']> {
  const result: NightlySummary['rescreen'] = {
    screened: 0,
    alerts: 0,
    completed: [],
    remaining: [],
    note: '',
  };
  const lists = (await getLists()).filter((l) => l.entries > 0);
  const runs = await allRuns();
  let subjects: ServerSubject[] | null = null;
  let left = budget;

  for (const list of lists) {
    const mine = runs.filter((r) => r.listId === list.id);
    if (mine.some((r) => r.versionKey === list.versionKey && r.status === 'completed')) continue;

    // A scheduled run against a version that has since been replaced is over.
    for (const old of mine) {
      if (
        old.trigger === 'scheduled' &&
        old.status === 'running' &&
        old.versionKey !== list.versionKey
      ) {
        await screeningRuns.put(old.id, { ...old, status: 'stopped', finishedAt: now() });
      }
    }

    subjects ??= await loadScreeningSubjects();
    const run: RescreenRun = mine.find(
      (r) =>
        r.trigger === 'scheduled' && r.status === 'running' && r.versionKey === list.versionKey,
    ) ?? {
      id: crypto.randomUUID(),
      listId: list.id,
      listName: list.name,
      versionDate: list.versionDate,
      versionKey: list.versionKey,
      startedAt: now(),
      finishedAt: '',
      status: 'running',
      screened: 0,
      total: subjects.length,
      alerts: 0,
      trigger: 'scheduled',
      startedBy: 'Scheduled',
    };
    const pending = run.cursor ? subjects.filter((s) => s.id > run.cursor!) : subjects;
    const room = left > 0 ? Math.max(1, Math.floor(left / list.entries)) : 0;
    const slice = pending.slice(0, Math.min(room, MAX_PEOPLE_PER_CALL));
    if (slice.length) {
      const batch = await screenBatch(list.id, slice);
      left -= slice.length * list.entries;
      run.screened += batch.screened;
      run.alerts += batch.alerts.length;
      run.cursor = slice[slice.length - 1]!.id;
      result.screened += batch.screened;
      result.alerts += batch.alerts.length;
    }
    run.total = Math.max(subjects.length, run.screened);
    if (slice.length === pending.length) {
      run.status = 'completed';
      run.finishedAt = now();
      result.completed.push(list.name);
    } else {
      result.remaining.push({ listName: list.name, screened: run.screened, total: run.total });
    }
    await screeningRuns.put(run.id, run);
  }
  if (result.completed.length) await prune(await allRuns());
  return result;
}
