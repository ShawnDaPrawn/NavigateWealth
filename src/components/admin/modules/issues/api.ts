import { api } from '../../../../utils/api/client';
import { TasksAPI } from '../tasks';
import type {
  QualityIssueAutomationRun,
  QualityIssue,
  QualityIssueSnapshot,
  QualityIssueWorkflowState,
  QualityIssueWorkflowUpdate,
} from './types';
import {
  applyQualityIssueWorkflow,
  createQualityIssueFingerprint,
  inferQualityIssueCategory,
  inferQualityIssuePriority,
  summarizeQualityIssues,
} from '../../../../shared/quality/qualityIssues';
import { buildQualityIssueTaskPlan } from '../../../../shared/quality/qualityIssueTasks';
import { asIssueEventPage, type IssueEventPage } from '../../../../shared/quality/issueEvents';
import {
  asIssueEventMatches,
  type IssueEventSearchResult,
} from '../../../../shared/quality/issueEventSearch';
import {
  asInboundFilters,
  type InboundFilter,
  type InboundFilterInput,
} from '../../../../shared/quality/inboundFilters';
import {
  asIssueInsights,
  asIssueOverview,
  type IssueInsights,
  type IssueOverview,
} from '../../../../shared/quality/issueInsights';

function normalizeSnapshotForClient(snapshot: QualityIssueSnapshot): QualityIssueSnapshot {
  const issues = (snapshot.issues || []).map((issue) => {
    const category = issue.category || inferQualityIssueCategory(issue.source, issue.ruleId);
    const priority =
      issue.priority ||
      inferQualityIssuePriority({
        source: issue.source,
        severity: issue.severity,
        category,
        cvssScore: issue.cvssScore,
      });
    const normalizedIssue = {
      ...issue,
      category,
      priority,
    };

    return {
      ...normalizedIssue,
      fingerprint: issue.fingerprint || createQualityIssueFingerprint(normalizedIssue),
    };
  });

  return {
    ...snapshot,
    issues,
    summary: summarizeQualityIssues(issues),
  };
}

export async function fetchQualityIssuesSnapshot(): Promise<QualityIssueSnapshot> {
  const response = await api.get<{ success: boolean; snapshot: QualityIssueSnapshot }>(
    '/quality-issues',
  );
  return normalizeSnapshotForClient(response.snapshot);
}

/** Recent activity per issue, keyed by fingerprint. Issues with no recent event are absent. */
export async function fetchIssueOverview(): Promise<IssueOverview> {
  const response = await api.get<{ success: boolean; overview: unknown }>(
    '/quality-issues/overview',
  );
  return asIssueOverview(response.overview);
}

/** Totals, series and breakdowns for one issue. */
export async function fetchIssueInsights(fingerprint: string): Promise<IssueInsights> {
  const response = await api.get<{ success: boolean; insights: unknown }>(
    `/quality-issues/insights?fingerprint=${encodeURIComponent(fingerprint)}`,
  );
  return asIssueInsights(response.insights);
}

/**
 * The issues with an event that contains every word of `query`, keyed by
 * fingerprint, and whether more matched than could be named. Sent in the
 * body: a search can be a user id or a request id, and neither belongs in an
 * address.
 */
export async function searchIssueEvents(query: string): Promise<IssueEventSearchResult> {
  const response = await api.post<{ success: boolean; matches: unknown; truncated?: unknown }>(
    '/quality-issues/events/search',
    { query },
  );
  return {
    matches: asIssueEventMatches(response.matches),
    truncated: response.truncated === true,
  };
}

/** One page of an issue's events, newest first. `before` reads the next, older page. */
export async function fetchIssueEvents(
  fingerprint: string,
  before?: string,
): Promise<IssueEventPage> {
  const cursor = before ? `&before=${encodeURIComponent(before)}` : '';
  const response = await api.get<unknown>(
    `/quality-issues/events?fingerprint=${encodeURIComponent(fingerprint)}${cursor}`,
  );
  return asIssueEventPage(response);
}

/** The rules that drop matching browser reports before they are stored. */
export async function fetchInboundFilters(): Promise<InboundFilter[]> {
  const response = await api.get<{ success: boolean; filters: unknown }>('/quality-issues/filters');
  return asInboundFilters(response.filters);
}

export async function createInboundFilter(input: InboundFilterInput): Promise<void> {
  await api.post('/quality-issues/filters', input);
}

export async function deleteInboundFilter(id: string): Promise<void> {
  await api.delete(`/quality-issues/filters/${encodeURIComponent(id)}`);
}

/**
 * Merge one issue into another (the same fault, filed twice). Answers with
 * the issue the two are now shown under, which is `into` unless that one was
 * itself merged.
 */
export async function mergeQualityIssue(from: string, into: string): Promise<string> {
  const response = await api.post<{ success: boolean; primary?: unknown }>(
    '/quality-issues/merges',
    { from, into },
  );
  return typeof response.primary === 'string' && response.primary ? response.primary : into;
}

/** Undo a merge: the issue stands as itself again. */
export async function unmergeQualityIssue(fingerprint: string): Promise<void> {
  await api.post('/quality-issues/merges/remove', { fingerprint });
}

export async function updateQualityIssueWorkflow(
  input: QualityIssueWorkflowUpdate,
): Promise<QualityIssueWorkflowState> {
  const response = await api.patch<{ success: boolean; workflow: QualityIssueWorkflowState }>(
    '/quality-issues/workflow',
    input,
  );

  return response.workflow;
}

export async function runQualityIssueAutomation(): Promise<{
  automation: QualityIssueAutomationRun;
  snapshot: QualityIssueSnapshot;
}> {
  const response = await api.post<{
    success: boolean;
    automation: QualityIssueAutomationRun;
    snapshot: QualityIssueSnapshot;
  }>('/quality-issues/automation/run', {});

  return {
    automation: response.automation,
    snapshot: normalizeSnapshotForClient(response.snapshot),
  };
}

function buildIssueTaskPayload(issue: QualityIssue) {
  const plan = buildQualityIssueTaskPlan(issue);

  return {
    title: plan.title,
    description: plan.description,
    priority: issue.priority,
    category: 'internal' as const,
    tags: plan.tags,
  };
}

/** Tasks that are not linked to their issue yet: a second try goes on where the first one failed. */
const unlinkedTasks = new Map<
  string,
  { task: Awaited<ReturnType<typeof TasksAPI.createTask>>; hasChecklist: boolean }
>();

export async function createQualityIssueRemediationTask(issue: QualityIssue) {
  const taskPlan = buildQualityIssueTaskPlan(issue);
  const made = unlinkedTasks.get(issue.fingerprint) ?? {
    task: await TasksAPI.createTask(buildIssueTaskPayload(issue)),
    hasChecklist: false,
  };
  unlinkedTasks.set(issue.fingerprint, made);
  const { task } = made;
  // Only once: somebody may have ticked a step before the link is tried again.
  if (!made.hasChecklist) {
    await TasksAPI.saveChecklist(
      task.id,
      taskPlan.checklist.map((text, index) => ({
        id: `${task.id}-issue-step-${index + 1}`,
        text,
        completed: false,
      })),
    );
    made.hasChecklist = true;
  }
  const workflow = await updateQualityIssueWorkflow({
    fingerprint: issue.fingerprint,
    linkedTaskId: task.id,
    linkedTaskTitle: task.title,
    status: issue.status === 'open' ? 'acknowledged' : issue.status,
    ownerName: issue.ownerName || undefined,
    statusNote: issue.statusNote || taskPlan.statusNote,
    resolutionEvidence: issue.resolutionEvidence || undefined,
  });
  unlinkedTasks.delete(issue.fingerprint);

  return {
    task,
    workflow,
    issue: applyQualityIssueWorkflow(issue, workflow),
  };
}
