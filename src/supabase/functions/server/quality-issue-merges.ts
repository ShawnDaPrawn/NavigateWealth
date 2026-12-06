/**
 * Merged issues, server side: the pointers live in `quality_issue_merges`
 * (migration 20261206204452), which only this function reads. What a merge
 * means, and the folding of the list, is shared with the screen
 * (`shared/quality/issueMerges.ts`).
 *
 * Nothing rewrites an issue or an event. A merge is one row per alias;
 * removing the row undoes it.
 */
import { createModuleLogger } from './stderr-logger.ts';
import { getClient } from './quality-issue-events.ts';
import {
  MAX_ISSUE_MERGES,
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
