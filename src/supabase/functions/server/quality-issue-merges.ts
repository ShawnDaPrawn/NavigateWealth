/**
 * Merged issues, server side: the pointers live in `quality_issue_merges`
 * (migration 20261206204452), which only this function reads and
 * writes. What a merge means, and the folding of the list, is shared with the
 * screen (`shared/quality/issueMerges.ts`).
 *
 * Nothing here rewrites an issue or an event. A merge is one row per alias;
 * removing the row undoes it.
 */
import { createModuleLogger } from './stderr-logger.ts';
import { getClient } from './quality-issue-events.ts';
import {
  MAX_ISSUE_MERGES,
  asIssueMergeMap,
  planIssueMerge,
  type IssueMergeMap,
} from '../../../shared/quality/issueMerges.ts';

const log = createModuleLogger('quality-issue-merges');

const TABLE = 'quality_issue_merges';

/** Every merge, alias → primary. Throws when the table cannot be read. */
export async function loadIssueMerges(): Promise<IssueMergeMap> {
  const client = getClient();
  if (!client) return {};
  const { data, error } = await client
    .from(TABLE)
    .select('alias_fingerprint, primary_fingerprint')
    .order('merged_at', { ascending: false })
    .limit(MAX_ISSUE_MERGES);
  if (error) throw new Error(`Reading issue merges failed: ${error.message}`);
  const merges: Record<string, unknown> = {};
  for (const row of Array.isArray(data) ? data : []) {
    if (typeof row?.alias_fingerprint === 'string') {
      merges[row.alias_fingerprint] = row.primary_fingerprint;
    }
  }
  return asIssueMergeMap(merges);
}

/**
 * The merges for a read of the list or of an issue's events. If the table
 * cannot be read the answer is "none": the issues show unmerged, which is
 * wrong by a row but loses nothing, where failing would lose the whole list.
 */
export async function loadIssueMergesOrNone(): Promise<IssueMergeMap> {
  try {
    return await loadIssueMerges();
  } catch (error) {
    log.warn('Issue merges could not be read; showing issues unmerged', {
      error: error instanceof Error ? error.message : String(error),
    });
    return {};
  }
}

export type MergeIssueResult =
  { ok: true; primary: string; merged: string[] } | { ok: false; reason: 'same' | 'full' };

/**
 * Merge `from` into `into`. Anything already merged into `from` moves with
 * it, and merging into an issue that is itself merged goes to its primary,
 * so pointers never chain. `mergedBy` is the admin's user id; it stays in the
 * table.
 */
export async function mergeIssue(
  from: string,
  into: string,
  mergedBy?: string,
): Promise<MergeIssueResult> {
  const client = getClient();
  if (!client) throw new Error('The merges table is not reachable from this environment.');

  const plan = planIssueMerge(await loadIssueMerges(), from, into);
  if (!plan.ok) return plan;

  const { error } = await client.from(TABLE).upsert(
    plan.aliases.map((alias) => ({
      alias_fingerprint: alias,
      primary_fingerprint: plan.primary,
      merged_at: new Date().toISOString(),
      merged_by: mergedBy ?? null,
    })),
    { onConflict: 'alias_fingerprint' },
  );
  if (error) throw new Error(`Merging issues failed: ${error.message}`);
  return { ok: true, primary: plan.primary, merged: plan.aliases };
}

/** Undo one merge: the issue stands as itself again. Nothing happens for an issue that is not merged. */
export async function unmergeIssue(alias: string): Promise<void> {
  const client = getClient();
  if (!client) throw new Error('The merges table is not reachable from this environment.');
  const { error } = await client.from(TABLE).delete().eq('alias_fingerprint', alias);
  if (error) throw new Error(`Unmerging an issue failed: ${error.message}`);
}
