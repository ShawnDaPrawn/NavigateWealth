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

const sightings = (issue: QualityIssue) => Math.max(1, issue.occurrences || 1);
const newestFirst = (a: { lastSeenAt: string }, b: { lastSeenAt: string }) =>
  Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt);

/**
 * One row for a group: `face` is what the row says about itself, `members`
 * are the issues whose sightings it counts (each once), and `merged` are the
 * ones listed on the row as merged into it.
 */
function foldGroup(
  face: QualityIssue,
  members: QualityIssue[],
  merged: QualityIssue[],
): QualityIssue {
  const [first, ...others] = members;
  let firstSeenAt = first.firstSeenAt;
  let lastSeenAt = first.lastSeenAt;
  let occurrences = sightings(first);
  let releases = first.releases;
  let anonymous = first.anonymous === true;
  let affectedUsers = first.affectedUsers ?? 0;
  const userIds = new Set(first.affectedUserIds ?? []);
  let everyPartNamesItsUsers = (first.affectedUsers ?? 0) === userIds.size;

  for (const part of others) {
    firstSeenAt = earliest(firstSeenAt, part.firstSeenAt);
    lastSeenAt = latest(lastSeenAt, part.lastSeenAt);
    occurrences += sightings(part);
    releases = mergeReleaseSightings(releases, part.releases);
    anonymous = anonymous && part.anonymous === true;
    affectedUsers += part.affectedUsers ?? 0;
    for (const id of part.affectedUserIds ?? []) userIds.add(id);
    everyPartNamesItsUsers &&= (part.affectedUsers ?? 0) === (part.affectedUserIds?.length ?? 0);
  }

  // One person who hit both is one person, where the ids are there to tell.
  const people = everyPartNamesItsUsers ? userIds.size : affectedUsers;

  return {
    ...face,
    firstSeenAt,
    lastSeenAt,
    occurrences,
    ...(releases && releases.length > 0 ? { releases } : {}),
    anonymous: anonymous || undefined,
    affectedUsers: people > 0 ? people : undefined,
    affectedUserIds: userIds.size > 0 ? [...userIds] : undefined,
    mergedIssues: merged
      .map((part) => ({
        fingerprint: part.fingerprint,
        source: part.source,
        title: part.title,
        message: part.message,
        summary: part.summary,
        occurrences: sightings(part),
        lastSeenAt: part.lastSeenAt,
      }))
      .sort(newestFirst),
  };
}

/**
 * The list with every merged issue folded into its primary: one row, the
 * counts added up, seen from the earliest first sighting to the latest last
 * one, in every release either was seen in. The primary keeps its own title
 * and, because this runs before the workflow is applied, its own status,
 * owner and notes.
 *
 * A merged issue is always shown under the fingerprint it was merged into,
 * one level up and no further. That is exactly how the database counts its
 * events (`coalesce(primary_fingerprint, fingerprint)`), so a row and its
 * activity, its events and its search matches are always found under the
 * same name. When the issue merged into has left the list (the stores keep
 * the most recent issues only) the group is still one row under that
 * fingerprint, with the status and owner it had: it says what the most
 * recently seen merged issue says, and lists every merged issue so each can
 * be unmerged.
 */
export function foldMergedIssues(issues: QualityIssue[], merges: IssueMergeMap): QualityIssue[] {
  if (Object.keys(merges).length === 0) return issues;

  const merged = new Map<string, QualityIssue[]>();
  const own: QualityIssue[] = [];
  for (const issue of issues) {
    const primary = merges[issue.fingerprint];
    if (primary && primary !== issue.fingerprint) {
      merged.set(primary, [...(merged.get(primary) ?? []), issue]);
    } else {
      own.push(issue);
    }
  }
  if (merged.size === 0) return issues;

  const rows = own.map((issue) => {
    const parts = merged.get(issue.fingerprint);
    merged.delete(issue.fingerprint);
    return parts ? foldGroup(issue, [issue, ...parts], parts) : issue;
  });
  // What is left was merged into an issue that has no row of its own here.
  for (const [primary, parts] of merged) {
    const newest = [...parts].sort(newestFirst);
    rows.push(foldGroup({ ...newest[0], fingerprint: primary }, newest, newest));
  }
  return rows.sort(newestFirst);
}
