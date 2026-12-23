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

// The same issue must address the same draft task even after a reload.
// SHA-256 with a domain tag, truncated and marked as a UUIDv8 (RFC 9562).
async function remediationId(fingerprint: string) {
  const name = new TextEncoder().encode('navigate-wealth:issue-task:' + fingerprint);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', name));
  digest[6] = (digest[6] & 15) | 128;
  digest[8] = (digest[8] & 63) | 128;
  const hex = Array.from(digest.slice(0, 16), (n) => n.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

export async function createQualityIssueRemediationTask(issue: QualityIssue) {
  const taskPlan = buildQualityIssueTaskPlan(issue);
  const id = await remediationId(issue.fingerprint);
  // The server inserts the task and checklist in a single transaction.
  const task = await TasksAPI.createTask({
    id,
    title: taskPlan.title,
    description: taskPlan.description,
    priority: issue.priority,
    category: 'internal',
    tags: taskPlan.tags,
    checklist: taskPlan.checklist.map((text, index) => ({
      id: id + '-issue-step-' + (index + 1),
      text,
      completed: false,
    })),
  }).catch(async (error: unknown) => {
    // A previous insert may have succeeded before the workflow update failed.
    // Reuse the existing task and leave its checklist progress untouched.
    const details = (error as { details?: { statusCode?: number } } | null)?.details;
    if (details?.statusCode !== 409) throw error;
    const existing = await TasksAPI.getTask(id);
    if (
      existing.id !== id ||
      !existing.tags?.includes('issue-manager') ||
      !existing.description?.includes(issue.fingerprint)
    )
      throw error;
    return existing;
  });
  const workflow = await updateQualityIssueWorkflow({
    fingerprint: issue.fingerprint,
    linkedTaskId: task.id,
    linkedTaskTitle: task.title,
    status: issue.status === 'open' ? 'acknowledged' : issue.status,
    ownerName: issue.ownerName || undefined,
    statusNote: issue.statusNote || taskPlan.statusNote,
    resolutionEvidence: issue.resolutionEvidence || undefined,
  });

  return {
    task,
    workflow,
    issue: applyQualityIssueWorkflow(issue, workflow),
  };
}
