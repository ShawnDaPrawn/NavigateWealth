/**
 * The review sheet for one issue. Reads top to bottom in the order you need
 * it: what it is, your response (status, owner, note), what happened, what to
 * do next, how often it happens and to whom, then the reference details. Save sits in a footer that stays
 * in view at the bottom of the page. Owns only the unsaved draft; saving and task creation are the
 * module's handlers.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronLeft, Loader2, Wrench } from 'lucide-react';
import { Button } from '../../../../ui/button';
import { Checkbox } from '../../../../ui/checkbox';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { Textarea } from '../../../../ui/textarea';
import { RadioGroup, RadioGroupItem } from '../../../../ui/radio-group';
import { ToggleGroup, ToggleGroupItem } from '../../../../ui/toggle-group';
import {
  getQualityIssueResponseSlaHours,
  isQualityIssuePastResponseSla,
  isQualityIssueSettled,
} from '../../../../../shared/quality/qualityIssues';
import { recommendQualityIssueActions } from '../../../../../shared/quality/issueRecommendations';
import { describeStoredIssue } from '../../../../../shared/quality/issueLabels';
import type { IssueOverview } from '../../../../../shared/quality/issueInsights';
import { useCurrentUserPermissions } from '../../personnel/shell';
import { taskAddress } from '../../tasks/shell';
import { shortRelease } from '../issueActivity';
import {
  categoryLabels,
  formatCvssScore,
  formatDate,
  formatHours,
  formatIssueLocation,
  formatRelativeTime,
  pluralize,
  severityLabels,
  sourceLabels,
  statusLabels,
} from '../issuePresentation';
import type { QualityIssue, QualityIssueStatus, QualityIssueWorkflowUpdate } from '../types';
import {
  IssueDiagnosis,
  IssueSignalBadges,
  PriorityBadge,
  SectionHeading,
  WorkflowBadge,
} from './IssueBadges';
import {
  describeIgnoreRule,
  ignoreRuleOptions,
  ignoreRulePayload,
  initialIgnoreRule,
  type IgnoreRule,
} from '../issueIgnore';
import { IssueActivity } from './IssueActivity';
import { IssueEvents } from './IssueEvents';
import { IssueMerging } from './IssueMerging';

const WORKFLOW_STATUSES: QualityIssueStatus[] = ['open', 'acknowledged', 'resolved', 'ignored'];

/** Errors caught while the app runs. Only these have events and releases. */
function isRuntimeIssue(issue: QualityIssue) {
  return issue.source === 'runtime-client' || issue.source === 'runtime-server';
}

interface WorkflowDraft {
  status: QualityIssueStatus;
  ownerName: string;
  statusNote: string;
  resolutionEvidence: string;
  /** The fix has not shipped yet: stay closed until a newer build is live. */
  resolvedInNextRelease: boolean;
  /** What brings an ignored issue back. */
  ignoreRule: IgnoreRule;
}

function draftOf(
  issue: Pick<
    QualityIssue,
    'status' | 'ownerName' | 'statusNote' | 'resolutionEvidence' | 'resolvedInNextRelease'
  >,
): WorkflowDraft {
  return {
    status: issue.status,
    ownerName: issue.ownerName || '',
    statusNote: issue.statusNote || '',
    resolutionEvidence: issue.resolutionEvidence || '',
    resolvedInNextRelease: issue.resolvedInNextRelease === true,
    ignoreRule: initialIgnoreRule(issue),
  };
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-4 py-2">
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-gray-900 wrap-anywhere">{children}</dd>
    </div>
  );
}

function IssueReferenceDetails({ issue, culprit }: { issue: QualityIssue; culprit?: string }) {
  const location = formatIssueLocation(issue);
  const cvssScore = formatCvssScore(issue.cvssScore);
  const isOverdue = isQualityIssuePastResponseSla(issue);
  const labels = describeStoredIssue(issue);
  const releases = (issue.releases ?? []).filter((sighting) => sighting.release).slice(0, 4);

  return (
    <section className="space-y-1">
      <SectionHeading>Details</SectionHeading>
      <dl className="divide-y divide-gray-100 text-sm">
        <DetailRow label="Source">
          {sourceLabels[issue.source]} · {categoryLabels[issue.category]} ·{' '}
          {severityLabels[issue.severity]}
        </DetailRow>
        {labels.area ? <DetailRow label="Area">{labels.area}</DetailRow> : null}
        {location ? (
          <DetailRow label="Location">
            <code className="text-xs">{location}</code>
          </DetailRow>
        ) : null}
        {culprit ? (
          <DetailRow label="Code">
            <code className="text-xs">{culprit}</code>
          </DetailRow>
        ) : null}
        {issue.route ? (
          <DetailRow label="Route">
            <code className="text-xs">{issue.route}</code>
          </DetailRow>
        ) : null}
        {issue.component ? <DetailRow label="Component">{issue.component}</DetailRow> : null}
        {issue.ruleId ? <DetailRow label="Rule">{issue.ruleId}</DetailRow> : null}
        <DetailRow label="First seen">{formatDate(issue.firstSeenAt)}</DetailRow>
        <DetailRow label="Last seen">{formatDate(issue.lastSeenAt)}</DetailRow>
        <DetailRow label="Occurrences">{issue.occurrences.toLocaleString('en-ZA')}</DetailRow>
        {issue.affectedUsers || issue.anonymous ? (
          <DetailRow label="Affected">
            {[
              issue.affectedUsers ? pluralize(issue.affectedUsers, 'signed-in user') : null,
              issue.anonymous ? 'signed-out visitors' : null,
            ]
              .filter(Boolean)
              .join(' and ')}
          </DetailRow>
        ) : null}
        <DetailRow label="Response target">
          {formatHours(getQualityIssueResponseSlaHours(issue))}
          {!isQualityIssueSettled(issue.status) ? (
            <span className={isOverdue ? 'text-red-700' : 'text-gray-500'}>
              {isOverdue ? ' · overdue' : ' · on track'}
            </span>
          ) : null}
        </DetailRow>
        {releases.length > 0 ? (
          <DetailRow label="Seen in">
            {releases.map((sighting, index) => (
              <span key={sighting.release}>
                {index > 0 ? ', ' : ''}
                <code className="text-xs" title={sighting.release}>
                  {shortRelease(sighting.release)}
                </code>{' '}
                <span className="text-gray-500">({pluralize(sighting.occurrences, 'time')})</span>
              </span>
            ))}
          </DetailRow>
        ) : null}
        {issue.status === 'resolved' && issue.awaitingNextRelease ? (
          <DetailRow label="Fixed in">The next release, which is not live yet</DetailRow>
        ) : issue.status === 'resolved' && issue.resolvedInRelease ? (
          <DetailRow label="Fixed in">
            <code className="text-xs" title={issue.resolvedInRelease}>
              {shortRelease(issue.resolvedInRelease)}
            </code>
          </DetailRow>
        ) : null}
        {issue.status === 'ignored' ? (
          <DetailRow label="Ignored">{describeIgnoreRule(issue)}</DetailRow>
        ) : issue.ignoreLapsed ? (
          <DetailRow label="Was ignored">
            {describeIgnoreRule(issue)}. It has, so it is back.
          </DetailRow>
        ) : null}
        {issue.reopenedAt ? (
          <DetailRow label="Reopened">
            {formatDate(issue.reopenedAt)} · {pluralize(issue.regressionCount || 1, 'time')} after
            being resolved
          </DetailRow>
        ) : null}
        {issue.packageName ? (
          <DetailRow label="Package">
            {issue.packageName}
            {issue.packageVersion ? `@${issue.packageVersion}` : ''}
            {issue.vulnerableRange ? (
              <span className="text-gray-500"> (affected: {issue.vulnerableRange})</span>
            ) : null}
          </DetailRow>
        ) : null}
        {issue.category === 'security' ? (
          <DetailRow label="Fix">
            {issue.fixAvailable
              ? `Available${issue.fixVersion ? ` in ${issue.fixVersion}` : ''}`
              : 'No fix published yet'}
          </DetailRow>
        ) : null}
        {issue.advisoryId || issue.cve || cvssScore ? (
          <DetailRow label="Advisory">
            {[issue.advisoryId, issue.cve, cvssScore ? `CVSS ${cvssScore}` : null]
              .filter(Boolean)
              .join(' · ')}
            {issue.referenceUrl ? (
              <a
                href={issue.referenceUrl}
                target="_blank"
                rel="noreferrer"
                className="ml-2 inline-flex items-center gap-0.5 text-purple-700 hover:text-purple-800"
              >
                Reference
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            ) : null}
          </DetailRow>
        ) : null}
        {issue.detectedBy ? <DetailRow label="Detected by">{issue.detectedBy}</DetailRow> : null}
        {issue.workflowUpdatedAt ? (
          <DetailRow label="Last updated">
            {formatDate(issue.workflowUpdatedAt)}
            {issue.workflowUpdatedBy ? ` by ${issue.workflowUpdatedBy}` : ''}
          </DetailRow>
        ) : null}
        <DetailRow label="Fingerprint">
          <code className="text-xs text-gray-600">{issue.fingerprint}</code>
        </DetailRow>
      </dl>
    </section>
  );
}

function IssueDetail({
  issue,
  culprit,
  issues,
  overview,
  onOpenIssue,
  onMerged,
  onUnmerged,
  onSave,
  onCreateTask,
}: {
  issue: QualityIssue;
  culprit?: string;
  issues: QualityIssue[];
  overview?: IssueOverview;
  onOpenIssue: (fingerprint: string) => void;
  onMerged: (primary: string) => void;
  onUnmerged: () => void;
  onSave: (update: QualityIssueWorkflowUpdate) => Promise<void>;
  /** Left out for somebody who may not make a task. */
  onCreateTask?: (issue: QualityIssue) => Promise<void>;
}) {
  const {
    status,
    ownerName,
    statusNote,
    resolutionEvidence,
    resolvedInNextRelease,
    ignoreUntilAt,
    ignoreUntilOccurrences,
  } = issue;
  const mayOpenTasks = useCurrentUserPermissions().canDo('tasks', 'view');
  const [draft, setDraft] = useState<WorkflowDraft>(() => draftOf(issue));
  const [isSaving, setIsSaving] = useState(false);
  const [isCreatingTask, setIsCreatingTask] = useState(false);

  // A save, a task link or a refresh changes the stored workflow; show it.
  useEffect(() => {
    setDraft(draftOf({ status, ownerName, statusNote, resolutionEvidence, resolvedInNextRelease }));
    // A new ignore rule leaves the status as it was, and still resets the form.
  }, [
    status,
    ownerName,
    statusNote,
    resolutionEvidence,
    resolvedInNextRelease,
    ignoreUntilAt,
    ignoreUntilOccurrences,
  ]);

  const draftIssue: QualityIssue = {
    ...issue,
    status: draft.status,
    ownerName: draft.ownerName.trim() || undefined,
    statusNote: draft.statusNote.trim() || undefined,
    resolutionEvidence: draft.resolutionEvidence.trim() || undefined,
  };
  const resolvingNow = draft.status === 'resolved' && issue.status !== 'resolved';
  const nextReleaseChanged =
    draft.status === 'resolved' &&
    draft.resolvedInNextRelease !== (issue.resolvedInNextRelease === true);
  const hasChanges =
    draftIssue.status !== issue.status ||
    draftIssue.ownerName !== (issue.ownerName || undefined) ||
    draftIssue.statusNote !== (issue.statusNote || undefined) ||
    draftIssue.resolutionEvidence !== (issue.resolutionEvidence || undefined) ||
    nextReleaseChanged ||
    (draft.status === 'ignored' && draft.ignoreRule !== initialIgnoreRule(issue));
  const hasEvents = isRuntimeIssue(issue);
  const nextSteps = recommendQualityIssueActions(draftIssue);
  // Once there is evidence (stored or drafted), keep the field on screen even
  // if the status moves off Resolved: anything saved must be visible.
  const showEvidence =
    draft.status === 'resolved' ||
    !!issue.resolutionEvidence ||
    draft.resolutionEvidence.trim() !== '';
  const labels = describeStoredIssue(issue);

  async function handleSave() {
    setIsSaving(true);
    try {
      await onSave({
        fingerprint: issue.fingerprint,
        status: draftIssue.status,
        ownerName: draftIssue.ownerName ?? null,
        statusNote: draftIssue.statusNote ?? null,
        resolutionEvidence: draftIssue.resolutionEvidence ?? null,
        // Only a resolution says which release has the fix, and only when it
        // is made or the box changes. Repeating it with a note edit would ask
        // the server to work the release out again.
        ...(hasEvents && draftIssue.status === 'resolved' && (resolvingNow || nextReleaseChanged)
          ? { resolvedInNextRelease: draft.resolvedInNextRelease }
          : {}),
        // Only an ignored issue has a rule; "as it is" sends none.
        ...(draftIssue.status === 'ignored' ? ignoreRulePayload(draft.ignoreRule, issue) : {}),
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleCreateTask() {
    setIsCreatingTask(true);
    try {
      await onCreateTask?.(draftIssue);
    } finally {
      setIsCreatingTask(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight text-nw-ink wrap-anywhere">
            {labels.title}
          </h1>
          <p className="text-sm text-nw-text-3">
            {[
              sourceLabels[issue.source],
              labels.area,
              issue.occurrences > 1
                ? `seen ${pluralize(issue.occurrences, 'time')}, last ${formatRelativeTime(issue.lastSeenAt)}`
                : `seen ${formatRelativeTime(issue.lastSeenAt)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {issue.linkedTaskId && mayOpenTasks && (
            <Button variant="outline" asChild>
              <a href={'/admin?' + taskAddress(issue.linkedTaskId)} title={issue.linkedTaskTitle}>
                View linked task
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </a>
            </Button>
          )}
          {!issue.linkedTaskId && onCreateTask && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleCreateTask()}
              disabled={isCreatingTask}
            >
              {isCreatingTask ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Wrench className="h-4 w-4" aria-hidden="true" />
              )}
              Create remediation task
            </Button>
          )}
          <Button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving || !hasChanges}
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            Save changes
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <PriorityBadge priority={issue.priority} />
        <WorkflowBadge status={issue.status} />
        <IssueSignalBadges issue={issue} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <div className="space-y-8 rounded-xl border border-nw-line bg-white px-6 py-6">
            <IssueDiagnosis issue={issue} />
            {nextSteps.length > 0 ? (
              <section className="space-y-3">
                <SectionHeading>Suggested next steps</SectionHeading>
                <ol className="list-decimal space-y-2 pl-5 text-sm text-gray-700 marker:text-gray-400">
                  {nextSteps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </section>
            ) : null}
          </div>
          {hasEvents ? <IssueActivity issue={issue} /> : null}
          {hasEvents ? <IssueEvents issue={issue} onOpenIssue={onOpenIssue} /> : null}
        </div>
        <div className="space-y-6">
          <div className="rounded-xl border border-nw-line bg-white px-6 py-6">
            <section className="space-y-4">
              <SectionHeading>Your response</SectionHeading>
              <div className="space-y-2">
                <Label id="issue-status-label">Status</Label>
                <ToggleGroup
                  type="single"
                  value={draft.status}
                  onValueChange={(value) =>
                    value &&
                    setDraft((current) => ({ ...current, status: value as QualityIssueStatus }))
                  }
                  aria-labelledby="issue-status-label"
                  className="grid w-full grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1"
                >
                  {WORKFLOW_STATUSES.map((value) => (
                    <ToggleGroupItem
                      key={value}
                      value={value}
                      className="h-8 rounded-md text-gray-600 hover:bg-transparent hover:text-gray-900 data-[state=on]:bg-white data-[state=on]:text-gray-900 data-[state=on]:shadow-sm"
                    >
                      {statusLabels[value]}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
              <div className="space-y-2">
                <Label htmlFor="issue-owner">Owner</Label>
                <Input
                  id="issue-owner"
                  value={draft.ownerName}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, ownerName: event.target.value }))
                  }
                  placeholder="Who is handling this?"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="issue-status-note">Note</Label>
                <Textarea
                  id="issue-status-note"
                  value={draft.statusNote}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, statusNote: event.target.value }))
                  }
                  placeholder="What's been decided, or what still needs to happen"
                  className="min-h-20 rounded-lg border-gray-200 bg-white shadow-sm"
                />
              </div>
              {draft.status === 'ignored' ? (
                <div className="space-y-2">
                  <Label id="issue-ignore-rule-label">Bring it back</Label>
                  <RadioGroup
                    value={draft.ignoreRule}
                    onValueChange={(value) =>
                      setDraft((current) => ({ ...current, ignoreRule: value as IgnoreRule }))
                    }
                    aria-labelledby="issue-ignore-rule-label"
                    className="gap-2"
                  >
                    {ignoreRuleOptions(issue).map((option) => (
                      <div key={option.value} className="flex items-start gap-2.5">
                        <RadioGroupItem
                          id={`issue-ignore-${option.value}`}
                          value={option.value}
                          className="mt-0.5"
                        />
                        <Label htmlFor={`issue-ignore-${option.value}`} className="font-normal">
                          {option.label}
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                  <p className="text-xs text-muted-foreground">
                    An ignored issue raises no alert and is not counted as needing attention.
                  </p>
                </div>
              ) : null}
              {hasEvents && draft.status === 'resolved' ? (
                <div className="flex items-start gap-2.5">
                  <Checkbox
                    id="issue-next-release"
                    checked={draft.resolvedInNextRelease}
                    onCheckedChange={(checked) =>
                      setDraft((current) => ({
                        ...current,
                        resolvedInNextRelease: checked === true,
                      }))
                    }
                    className="mt-0.5"
                  />
                  <div className="space-y-1">
                    <Label htmlFor="issue-next-release">The fix ships with the next release</Label>
                    <p className="text-xs text-muted-foreground">
                      Keeps this closed until a newer build is live. The build people are using now
                      still has the bug, and would reopen it.
                    </p>
                  </div>
                </div>
              ) : null}
              {showEvidence ? (
                <div className="space-y-2">
                  <Label htmlFor="issue-resolution-evidence">How do you know it's fixed?</Label>
                  <Textarea
                    id="issue-resolution-evidence"
                    value={draft.resolutionEvidence}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        resolutionEvidence: event.target.value,
                      }))
                    }
                    placeholder="Link the PR, commit, deploy or test run that proves it"
                    className="min-h-20 rounded-lg border-gray-200 bg-white shadow-sm"
                  />
                  <p className="text-xs text-muted-foreground">
                    Kept with the issue so the closure can be checked later, and used to flag a
                    regression if the same problem comes back.
                  </p>
                </div>
              ) : null}
            </section>
          </div>
          {hasEvents ? (
            <div className="rounded-xl border border-nw-line bg-white px-6 py-6">
              <IssueMerging
                issue={issue}
                issues={issues}
                overview={overview}
                onMerged={onMerged}
                onUnmerged={onUnmerged}
              />
            </div>
          ) : null}
          <div className="rounded-xl border border-nw-line bg-white px-6 py-6">
            <IssueReferenceDetails issue={issue} culprit={culprit} />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * One issue as a full page in place of the list (design system: records are
 * pages, never side panels). Renders nothing when no issue is open.
 */
export function IssueDetailSheet({
  issue,
  culprit,
  issues = [],
  overview,
  onClose,
  onOpenIssue,
  onMerged = () => {},
  onUnmerged = () => {},
  onSave,
  onCreateTask,
}: {
  issue: QualityIssue | null;
  /** The line of our code the newest event points at, when one is known. */
  culprit?: string;
  /** Every issue on the list: what this one can be merged into. */
  issues?: QualityIssue[];
  /** Recent activity for every issue: used to suggest issues at the same code. */
  overview?: IssueOverview;
  onClose: () => void;
  /** Open another issue from this one (an error on the same server request). */
  onOpenIssue: (fingerprint: string) => void;
  /** This issue was merged into `primary`. */
  onMerged?: (primary: string) => void;
  /** An issue was unmerged from this one. */
  onUnmerged?: () => void;
  onSave: (update: QualityIssueWorkflowUpdate) => Promise<void>;
  onCreateTask?: (issue: QualityIssue) => Promise<void>;
}) {
  if (!issue) return null;
  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onClose}
        className="inline-flex w-fit items-center gap-1 rounded text-sm text-nw-text-2 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Back to issues
      </button>
      <IssueDetail
        key={issue.fingerprint}
        issue={issue}
        culprit={culprit}
        onOpenIssue={onOpenIssue}
        issues={issues}
        overview={overview}
        onMerged={onMerged}
        onUnmerged={onUnmerged}
        onSave={onSave}
        onCreateTask={onCreateTask}
      />
    </div>
  );
}
