/**
 * Which issues the merge picker on an issue's page offers, and which it
 * suggests. What a merge means is `shared/quality/issueMerges.ts`.
 */
import type { IssueOverview } from '../../../../shared/quality/issueInsights';
import { describeStoredIssue } from '../../../../shared/quality/issueLabels';
import { canMergeIssue } from '../../../../shared/quality/issueMerges';
import type { QualityIssue } from './types';

/** How many suggestions the page shows. */
export const MAX_MERGE_SUGGESTIONS = 3;

/**
 * The piece of code a culprit line points at, without the line number:
 * `src/a.tsx:42 in save` is `src/a.tsx in save`. Two browsers report the same
 * fault a few columns apart, which can land on neighbouring lines of one
 * statement; the file and function are what they agree on. A culprit with no
 * function keeps its line, since a file alone says too little.
 */
export function culpritCode(culprit: string | undefined): string | null {
  const match = culprit?.trim().match(/^(.+?):(\d+)(?: in (.+))?$/);
  if (!match) return null;
  const [, file, line, fn] = match;
  return fn ? `${file} in ${fn}` : `${file}:${line}`;
}

/**
 * Other issues whose newest event points at the same code as this one's:
 * likely the same fault under another wording. Seen most recently first.
 * A suggestion only; nothing is merged until someone says so.
 */
export function sameCodeIssues(
  issue: QualityIssue,
  issues: QualityIssue[],
  overview: IssueOverview | undefined,
): QualityIssue[] {
  if (!overview || !canMergeIssue(issue)) return [];
  const code = culpritCode(overview[issue.fingerprint]?.culprit);
  if (!code) return [];
  return issues
    .filter(
      (other) =>
        other.fingerprint !== issue.fingerprint &&
        canMergeIssue(other) &&
        culpritCode(overview[other.fingerprint]?.culprit) === code,
    )
    .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
}

/** The issues this one can be merged into that match what is typed, newest first. */
export function mergeCandidates(
  issue: QualityIssue,
  issues: QualityIssue[],
  query: string,
): QualityIssue[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return issues
    .filter((other) => other.fingerprint !== issue.fingerprint && canMergeIssue(other))
    .filter((other) => {
      if (words.length === 0) return true;
      const labels = describeStoredIssue(other);
      const text = [labels.title, labels.summary, labels.text, labels.area, other.filePath]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
}
