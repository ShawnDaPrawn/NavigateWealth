/**
 * Merged issues, server side: the pointers live in `quality_issue_merges`
 * (migration 20261206204452), which only this function reads and
 * writes. The folding of the list is shared with the screen
 * (`shared/quality/issueMerges.ts`).
 *
 * Nothing here rewrites an issue or an event. A merge is one row per alias;
 * removing the row undoes it.
 *
 * A merge is written by the database function `merge_quality_issue`
 * (migration 20261207004350), never by reading the table here and then
 * writing it. Pointers must not chain, and what a merge has to write depends
 * on the pointers that exist: decided here, two admins merging at the same
 * moment each decided from a table the other was about to change, and left a
 * pointer to a pointer. The database function takes a lock, reads and writes
 * in one transaction.
 */
import { createModuleLogger } from './stderr-logger.ts';
import { getClient } from './quality-issue-events.ts';
import {
  MAX_ISSUE_MERGES,
  MAX_MERGED_PER_ISSUE,
  asIssueMergeMap,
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
 * Merge `from` into `into`, in one call to the database. Anything already
 * merged into `from` moves with it, and merging into an issue that is itself
 * merged goes to its primary, so pointers never chain. `mergedBy` is the
 * admin's user id; it stays in the table.
 */
export async function mergeIssue(
  from: string,
  into: string,
  mergedBy?: string,
): Promise<MergeIssueResult> {
  const client = getClient();
  if (!client) throw new Error('The merges table is not reachable from this environment.');

  const { data, error } = await client.rpc('merge_quality_issue', {
    p_from: from,
    p_into: into,
    p_by: mergedBy ?? null,
    p_max: MAX_MERGED_PER_ISSUE,
  });
  if (error) throw new Error(`Merging issues failed: ${error.message}`);

  const answer = (data ?? {}) as {
    ok?: unknown;
    primary?: unknown;
    merged?: unknown;
    reason?: unknown;
  };
  if (answer.ok === true && typeof answer.primary === 'string' && Array.isArray(answer.merged)) {
    return {
      ok: true,
      primary: answer.primary,
      merged: answer.merged.filter((alias): alias is string => typeof alias === 'string'),
    };
  }
  if (answer.ok === false && (answer.reason === 'same' || answer.reason === 'full')) {
    return { ok: false, reason: answer.reason };
  }
  throw new Error(
    'Merging issues failed: the database gave an answer this function does not know.',
  );
}

/** Undo one merge: the issue stands as itself again. Nothing happens for an issue that is not merged. */
export async function unmergeIssue(alias: string): Promise<void> {
  const client = getClient();
  if (!client) throw new Error('The merges table is not reachable from this environment.');
  const { error } = await client.from(TABLE).delete().eq('alias_fingerprint', alias);
  if (error) throw new Error(`Unmerging an issue failed: ${error.message}`);
}
