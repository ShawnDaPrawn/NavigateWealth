/**
 * Which issues the merge picker on an issue's page offers. What a merge means
 * is `shared/quality/issueMerges.ts`.
 */
import { describeStoredIssue } from '../../../../shared/quality/issueLabels';
import { canMergeIssue } from '../../../../shared/quality/issueMerges';
import type { QualityIssue } from './types';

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
