/**
 * Merging issues that are the same fault.
 *
 * Two reports are one issue when their fingerprints match, and a fingerprint
 * is built from the error's wording. The same fault worded two ways (Chrome
 * says "Cannot read properties of undefined", Safari "undefined is not an
 * object") is filed twice. A merge says: treat this issue as part of that
 * one.
 *
 * A merge is a pointer from one fingerprint (the alias) to another (the
 * primary). Nothing is rewritten: reports for the alias are still stored
 * under the alias, and the Issues screen folds them into the primary when it
 * reads. So unmerging is deleting the pointer, and both issues are back as
 * they were, with everything that arrived in between.
 */
import { mergeReleaseSightings, type QualityIssue } from './qualityIssues.ts';

/** Alias fingerprint → primary fingerprint. */
export type IssueMergeMap = Record<string, string>;

/** How many issues can be folded into one. */
export const MAX_MERGED_PER_ISSUE = 25;
/** How many merges are read. Far more than a practice will make. */
export const MAX_ISSUE_MERGES = 500;

/** Only errors caught while the app runs are merged: a CI finding is rebuilt on every run. */
export function canMergeIssue(issue: Pick<QualityIssue, 'source'>): boolean {
  return issue.source === 'runtime-client' || issue.source === 'runtime-server';
}

/** Reads a merge map from the database or the API. Anything malformed is left out. */
export function asIssueMergeMap(value: unknown): IssueMergeMap {
  const merges: IssueMergeMap = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return merges;
  for (const [alias, primary] of Object.entries(value as Record<string, unknown>)) {
    if (!alias || typeof primary !== 'string' || !primary || primary === alias) continue;
    merges[alias] = primary;
  }
  return merges;
}

/** The fingerprints folded into `primary`. */
export function aliasesOf(merges: IssueMergeMap, primary: string): string[] {
  return Object.keys(merges).filter((alias) => merges[alias] === primary);
}

/** The issue a fingerprint is shown under: its primary, or itself. */
export function primaryOf(merges: IssueMergeMap, fingerprint: string): string {
  return merges[fingerprint] ?? fingerprint;
}

export type IssueMergePlan =
  { ok: true; primary: string; aliases: string[] } | { ok: false; reason: 'same' | 'full' };

/**
 * What merging `from` into `into` writes. Pointers never chain: merging into
 * an issue that is itself merged goes to that issue's primary, and anything
 * already merged into `from` moves with it.
 */
export function planIssueMerge(merges: IssueMergeMap, from: string, into: string): IssueMergePlan {
  const primary = primaryOf(merges, into);
  if (primary === from || primaryOf(merges, from) === primary) return { ok: false, reason: 'same' };
  const aliases = [from, ...aliasesOf(merges, from)];
  if (aliasesOf(merges, primary).length + aliases.length > MAX_MERGED_PER_ISSUE) {
    return { ok: false, reason: 'full' };
  }
  return { ok: true, primary, aliases };
}

function earliest(left: string, right: string): string {
  return Date.parse(right) < Date.parse(left) ? right : left;
}

function latest(left: string, right: string): string {
  return Date.parse(right) > Date.parse(left) ? right : left;
}

function foldInto(primary: QualityIssue, parts: QualityIssue[]): QualityIssue {
  let firstSeenAt = primary.firstSeenAt;
  let lastSeenAt = primary.lastSeenAt;
  let occurrences = Math.max(1, primary.occurrences || 1);
  let releases = primary.releases;
  let anonymous = primary.anonymous === true;
  let affectedUsers = primary.affectedUsers ?? 0;
  const userIds = new Set(primary.affectedUserIds ?? []);
  let everyPartNamesItsUsers = (primary.affectedUsers ?? 0) === userIds.size;

  for (const part of parts) {
    firstSeenAt = earliest(firstSeenAt, part.firstSeenAt);
    lastSeenAt = latest(lastSeenAt, part.lastSeenAt);
    occurrences += Math.max(1, part.occurrences || 1);
    releases = mergeReleaseSightings(releases, part.releases);
    anonymous = anonymous && part.anonymous === true;
    affectedUsers += part.affectedUsers ?? 0;
    for (const id of part.affectedUserIds ?? []) userIds.add(id);
    everyPartNamesItsUsers &&= (part.affectedUsers ?? 0) === (part.affectedUserIds?.length ?? 0);
  }

  // One person who hit both is one person, where the ids are there to tell.
  const people = everyPartNamesItsUsers ? userIds.size : affectedUsers;

  return {
    ...primary,
    firstSeenAt,
    lastSeenAt,
    occurrences,
    ...(releases && releases.length > 0 ? { releases } : {}),
    anonymous: anonymous || undefined,
    affectedUsers: people > 0 ? people : undefined,
    affectedUserIds: userIds.size > 0 ? [...userIds] : undefined,
    mergedIssues: parts
      .map((part) => ({
        fingerprint: part.fingerprint,
        source: part.source,
        title: part.title,
        message: part.message,
        summary: part.summary,
        occurrences: Math.max(1, part.occurrences || 1),
        lastSeenAt: part.lastSeenAt,
      }))
      .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt)),
  };
}

/**
 * The list with every merged issue folded into its primary: one row, the
 * counts added up, seen from the earliest first sighting to the latest last
 * one, in every release either was seen in. The primary keeps its own title
 * and, because this runs before the workflow is applied, its own status,
 * owner and notes.
 *
 * A pointer to an issue that is not in the list (it aged out) is ignored, so
 * the alias shows as itself instead of vanishing.
 */
export function foldMergedIssues(issues: QualityIssue[], merges: IssueMergeMap): QualityIssue[] {
  if (Object.keys(merges).length === 0) return issues;

  const present = new Set(issues.map((issue) => issue.fingerprint));
  const parts = new Map<string, QualityIssue[]>();
  const kept: QualityIssue[] = [];
  for (const issue of issues) {
    const primary = merges[issue.fingerprint];
    if (primary && primary !== issue.fingerprint && present.has(primary) && !merges[primary]) {
      parts.set(primary, [...(parts.get(primary) ?? []), issue]);
    } else {
      kept.push(issue);
    }
  }
  if (parts.size === 0) return issues;

  return kept
    .map((issue) => {
      const folded = parts.get(issue.fingerprint);
      return folded ? foldInto(issue, folded) : issue;
    })
    .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
}
