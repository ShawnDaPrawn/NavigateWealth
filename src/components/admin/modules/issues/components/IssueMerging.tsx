/**
 * Merging, on an issue's page: the issues already merged into this one, each
 * with a way back, and a picker to merge this issue into another.
 *
 * A merge is for the same fault filed twice because it was worded two ways.
 * What it means is `shared/quality/issueMerges.ts`: nothing is rewritten, so
 * unmerging puts both back as they were.
 */
import { useMemo, useState } from 'react';
import { GitMerge, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { describeStoredIssue } from '../../../../../shared/quality/issueLabels';
import { MAX_MERGED_PER_ISSUE, canMergeIssue } from '../../../../../shared/quality/issueMerges';
import { useMergeIssue, useUnmergeIssue } from '../hooks';
import {
  MAX_MERGE_SUGGESTIONS,
  culpritCode,
  mergeCandidates,
  sameCodeIssues,
} from '../issueMerging';
import type { IssueOverview } from '../../../../../shared/quality/issueInsights';
import { formatRelativeTime, pluralize } from '../issuePresentation';
import type { QualityIssue } from '../types';
import { SectionHeading } from './IssueBadges';

/** How many issues the picker lists at once. Typing narrows it. */
const PICKER_ROWS = 6;

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Please try again.';
}

function seenLine(issue: Pick<QualityIssue, 'occurrences' | 'lastSeenAt'>): string {
  return `Seen ${pluralize(Math.max(1, issue.occurrences || 1), 'time')} · last ${formatRelativeTime(issue.lastSeenAt)}`;
}

export function IssueMerging({
  issue,
  issues,
  overview,
  onMerged,
  onUnmerged,
}: {
  issue: QualityIssue;
  /** Every issue on the list, to choose from. */
  issues: QualityIssue[];
  /** Where each issue's newest event points, to suggest the ones at the same code. */
  overview?: IssueOverview;
  /** The merge is stored: `primary` is the issue this one is now shown under. */
  onMerged: (primary: string) => void;
  /** A merge was undone: the list has one more issue. */
  onUnmerged: () => void;
}) {
  const merge = useMergeIssue();
  const unmerge = useUnmergeIssue();
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<QualityIssue | null>(null);

  const merged = issue.mergedIssues ?? [];
  const candidates = useMemo(() => mergeCandidates(issue, issues, query), [issue, issues, query]);
  const shown = candidates.slice(0, PICKER_ROWS);
  const suggestions = useMemo(
    () => sameCodeIssues(issue, issues, overview).slice(0, MAX_MERGE_SUGGESTIONS),
    [issue, issues, overview],
  );
  const sharedCode = culpritCode(overview?.[issue.fingerprint]?.culprit);

  if (!canMergeIssue(issue)) return null;

  function stopPicking() {
    setPicking(false);
    setQuery('');
    setTarget(null);
  }

  function confirmMerge(into: QualityIssue) {
    merge.mutate(
      { from: issue.fingerprint, into: into.fingerprint },
      {
        onSuccess: (primary) => {
          toast.success('Issues merged');
          onMerged(primary);
        },
        onError: (error) => toast.error(`The issues could not be merged. ${messageOf(error)}`),
      },
    );
  }

  function undoMerge(fingerprint: string) {
    unmerge.mutate(fingerprint, {
      onSuccess: () => {
        toast.success('Issue unmerged');
        onUnmerged();
      },
      onError: (error) => toast.error(`The issue could not be unmerged. ${messageOf(error)}`),
    });
  }

  return (
    <section className="space-y-4">
      <SectionHeading>
        {merged.length > 0 ? 'Merged issues' : 'Merge with another issue'}
      </SectionHeading>

      {merged.length > 0 ? (
        <ul className="space-y-3">
          {merged.map((part) => {
            const title = describeStoredIssue(part).title;
            const undoing = unmerge.isPending && unmerge.variables === part.fingerprint;
            return (
              <li key={part.fingerprint} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm wrap-anywhere text-gray-900">{title}</p>
                  <p className="mt-0.5 text-xs text-gray-500">{seenLine(part)}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => undoMerge(part.fingerprint)}
                  disabled={unmerge.isPending}
                  aria-label={`Unmerge ${title}`}
                  className="shrink-0"
                >
                  {undoing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                  Unmerge
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <p className="text-xs text-muted-foreground">
        {merged.length > 0
          ? 'Their events and counts are shown on this page. Unmerging puts an issue back on the list as it was.'
          : 'If another issue is this same fault worded differently, merge this one into it. Their events and counts are then shown together, and it can be undone.'}
      </p>

      {!picking && suggestions.length > 0 ? (
        <div className="space-y-2 rounded-lg border border-nw-line bg-gray-50 p-3">
          <p className="text-sm font-medium text-gray-900">Possibly the same fault</p>
          <p className="text-xs text-muted-foreground">
            {suggestions.length === 1 ? 'This issue points' : 'These issues point'} at the same code
            as this one: <code className="wrap-anywhere">{sharedCode}</code>
          </p>
          <ul className="space-y-2">
            {suggestions.map((other) => {
              const title = describeStoredIssue(other).title;
              return (
                <li key={other.fingerprint} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm wrap-anywhere text-gray-900">{title}</p>
                    <p className="mt-0.5 text-xs text-gray-500">{seenLine(other)}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setPicking(true);
                      setTarget(other);
                    }}
                    aria-label={`Merge into ${title}`}
                    className="shrink-0"
                  >
                    Merge into this
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {!picking ? (
        <Button variant="outline" size="sm" onClick={() => setPicking(true)}>
          <GitMerge className="h-4 w-4" aria-hidden="true" />
          Merge into another issue…
        </Button>
      ) : target ? (
        <div className="space-y-3 rounded-lg border border-nw-line bg-gray-50 p-3">
          <p className="text-sm text-gray-900">
            Merge this issue into{' '}
            <span className="font-medium wrap-anywhere">“{describeStoredIssue(target).title}”</span>
            ?
          </p>
          <p className="text-xs text-muted-foreground">
            This issue leaves the list. Its events and counts are shown under that issue, which
            keeps its own status, owner and notes. You can unmerge it from that issue’s page.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => confirmMerge(target)} disabled={merge.isPending}>
              {merge.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Merge issues
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setTarget(null)}
              disabled={merge.isPending}
            >
              Choose another
            </Button>
            <Button variant="ghost" size="sm" onClick={stopPicking} disabled={merge.isPending}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-lg border border-nw-line bg-gray-50 p-3">
          <div className="space-y-2">
            <Label htmlFor="issue-merge-search">Merge into</Label>
            <Input
              id="issue-merge-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find an issue by its title"
              autoComplete="off"
            />
          </div>
          {shown.length > 0 ? (
            <ul className="space-y-1.5">
              {shown.map((other) => {
                const full =
                  (other.mergedIssues?.length ?? 0) + merged.length + 1 > MAX_MERGED_PER_ISSUE;
                return (
                  <li key={other.fingerprint}>
                    <button
                      type="button"
                      onClick={() => setTarget(other)}
                      disabled={full}
                      className="w-full rounded-md border border-nw-line bg-white px-3 py-2 text-left hover:border-purple-300 focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="block text-sm wrap-anywhere text-gray-900">
                        {describeStoredIssue(other).title}
                      </span>
                      <span className="mt-0.5 block text-xs text-gray-500">
                        {full ? 'Already holds as many merged issues as it can' : seenLine(other)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-gray-600">
              {query.trim()
                ? 'No other issue matches that.'
                : 'There is no other issue to merge this one into.'}
            </p>
          )}
          {candidates.length > shown.length ? (
            <p className="text-xs text-muted-foreground">
              Showing the {shown.length} seen most recently of {candidates.length}. Type to narrow
              the list.
            </p>
          ) : null}
          <Button variant="ghost" size="sm" onClick={stopPicking}>
            Cancel
          </Button>
        </div>
      )}
    </section>
  );
}
