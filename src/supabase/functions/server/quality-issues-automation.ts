/**
 * Quality-issue workflow merging and the issue-manager task automation:
 * building, saving, and refreshing linked KV tasks and running the
 * automation pass. Moved verbatim from quality-issues-routes.ts.
 */
import * as kv from './kv_store.tsx';
import { taskChecklists } from './repositories/task-checklist-repository.ts';
import {
  getQualityIssueAutomationAlerts,
  hasQualityIssueRecurredAfterResolution,
  type QualityIssueAlert,
  type QualityIssueAutomationRun,
  type QualityIssue,
  type QualityIssuePriority,
  type QualityIssueWorkflowState,
  type QualityIssueWorkflowUpdate,
} from '../../../shared/quality/qualityIssues.ts';
import { AUTOMATION_STATE_KEY } from './quality-issues-normalize.ts';
import { buildQualityIssueTaskPlan } from '../../../shared/quality/qualityIssueTasks.ts';
import { createKvRepository } from './repositories/kv-repository.ts';
import { isWaiting, type KvTask, type RawKvTask } from './tasks-types.ts';

/**
 * Tasks, read and written through the repository. The automation reads the
 * whole namespace once per run (the task board holds hundreds of rows, not
 * thousands) and uses that one read for the next sort order and for settling
 * to-dos whose issue has closed.
 */
const taskRepo = createKvRepository<RawKvTask>('task:');

/**
 * `currentRelease` is the newest registered release, handed in by the route
 * when someone resolves an issue on the screen: it is recorded as the build
 * the fix is in, so an older build still running in someone's tab cannot
 * reopen the issue. See quality-issues-releases.ts.
 */
export function mergeWorkflowState(
  existing: QualityIssueWorkflowState | undefined,
  update: QualityIssueWorkflowUpdate,
  actorLabel: string,
  currentRelease?: { release: string; registeredAt: string },
): QualityIssueWorkflowState {
  const now = new Date().toISOString();
  const nextStatus = update.status || existing?.status || 'open';
  // Resolving now, as opposed to editing a note on something already resolved.
  const resolvingNow = nextStatus === 'resolved' && !existing?.resolvedAt;
  const inNextRelease =
    nextStatus !== 'resolved'
      ? undefined
      : update.resolvedInNextRelease === undefined
        ? existing?.resolvedInNextRelease
        : update.resolvedInNextRelease || undefined;
  // Which build the fix is in. Left alone unless this call resolves the issue
  // or unticks "in the next release". An unticked box that was never ticked
  // is not a change: a note edit that repeats it must not move the fix to a
  // newer release, or the builds in between could never reopen the issue.
  const leavingNextRelease =
    update.resolvedInNextRelease === false && existing?.resolvedInNextRelease === true;
  const pinRelease =
    nextStatus === 'resolved' && !inNextRelease
      ? resolvingNow || leavingNextRelease
        ? currentRelease
        : existing?.fixRegisteredAt
          ? { release: existing.resolvedInRelease ?? '', registeredAt: existing.fixRegisteredAt }
          : undefined
      : undefined;

  // Ignoring now, or giving an ignored issue a new rule. Otherwise an edit to
  // an ignored issue's note keeps the rule it has.
  const ignoring = nextStatus === 'ignored';
  const newIgnoreRule =
    ignoring &&
    (existing?.status !== 'ignored' ||
      update.ignoreUntilAt !== undefined ||
      update.ignoreUntilOccurrences !== undefined);

  return {
    fingerprint: update.fingerprint,
    status: nextStatus,
    ignoredAt: !ignoring ? undefined : newIgnoreRule ? now : existing?.ignoredAt || now,
    ignoreUntilAt: !ignoring
      ? undefined
      : newIgnoreRule
        ? update.ignoreUntilAt || undefined
        : existing?.ignoreUntilAt,
    ignoreUntilOccurrences: !ignoring
      ? undefined
      : newIgnoreRule
        ? update.ignoreUntilOccurrences || undefined
        : existing?.ignoreUntilOccurrences,
    ownerName: update.ownerName === undefined ? existing?.ownerName : update.ownerName || undefined,
    statusNote:
      update.statusNote === undefined ? existing?.statusNote : update.statusNote || undefined,
    resolutionEvidence:
      update.resolutionEvidence === undefined
        ? existing?.resolutionEvidence
        : update.resolutionEvidence || undefined,
    linkedTaskId:
      update.linkedTaskId === undefined ? existing?.linkedTaskId : update.linkedTaskId || undefined,
    linkedTaskTitle:
      update.linkedTaskTitle === undefined
        ? existing?.linkedTaskTitle
        : update.linkedTaskTitle || undefined,
    workflowUpdatedAt: now,
    workflowUpdatedBy: actorLabel,
    acknowledgedAt:
      nextStatus === 'acknowledged'
        ? existing?.acknowledgedAt || now
        : nextStatus === 'resolved'
          ? existing?.acknowledgedAt || now
          : undefined,
    resolvedAt: nextStatus === 'resolved' ? existing?.resolvedAt || now : undefined,
    reopenedAt: existing?.reopenedAt,
    reopenedFromResolvedAt: existing?.reopenedFromResolvedAt,
    regressionCount: existing?.regressionCount,
    resolvedInRelease: pinRelease?.release || undefined,
    fixRegisteredAt: pinRelease?.registeredAt,
    resolvedInNextRelease: inNextRelease,
  };
}

/**
 * `judgedBy` is the same workflow map with each resolution's fix release
 * worked out (`withFixReleases`). The recurrence test reads that; what is
 * stored is built from `workflowState`, so a worked-out value is never written
 * back as if someone had chosen it.
 */
export function reopenRecurringWorkflows(
  issues: QualityIssue[],
  workflowState: Record<string, QualityIssueWorkflowState>,
  judgedBy: Record<string, QualityIssueWorkflowState> = workflowState,
): { workflowState: Record<string, QualityIssueWorkflowState>; changed: boolean } {
  const now = new Date().toISOString();
  let changed = false;
  const nextWorkflowState = { ...workflowState };

  for (const issue of issues) {
    const workflow = nextWorkflowState[issue.fingerprint];
    if (!workflow || !hasQualityIssueRecurredAfterResolution(issue, judgedBy[issue.fingerprint])) {
      continue;
    }

    nextWorkflowState[issue.fingerprint] = {
      ...workflow,
      fingerprint: issue.fingerprint,
      status: 'open',
      resolvedAt: undefined,
      acknowledgedAt: undefined,
      reopenedAt: issue.lastSeenAt,
      reopenedFromResolvedAt: workflow.resolvedAt,
      regressionCount: (workflow.regressionCount || 0) + 1,
      resolvedInRelease: undefined,
      fixRegisteredAt: undefined,
      resolvedInNextRelease: undefined,
      workflowUpdatedAt: now,
      workflowUpdatedBy: 'quality-feed',
    };
    changed = true;
  }

  return { workflowState: nextWorkflowState, changed };
}

export function taskKey(id: string): string {
  return `task:${id}`;
}

export { taskChecklistKey } from './repositories/task-checklist-repository.ts';

async function loadAllTasks(): Promise<RawKvTask[]> {
  try {
    const rows = await taskRepo.listAll('issue manager automation: sort order and settling');
    return Array.isArray(rows) ? rows.filter((task) => task && typeof task === 'object') : [];
  } catch {
    return [];
  }
}

export function nextTaskSortOrder(tasks: RawKvTask[], status = 'new'): number {
  return (
    tasks
      .filter((task) => task.status === status)
      .reduce((max, task) => Math.max(max, Number(task.sort_order ?? task.sortOrder ?? 0)), -1) + 1
  );
}

export async function getNextTaskSortOrder(status = 'new'): Promise<number> {
  return nextTaskSortOrder(await loadAllTasks(), status);
}

export function buildTaskChecklist(taskId: string, checklist: string[]) {
  return checklist.map((text, index) => ({
    id: `${taskId}-issue-step-${index + 1}`,
    text,
    completed: false,
  }));
}

export function isIssueManagerTask(task: Record<string, unknown>): boolean {
  const tags = Array.isArray(task.tags) ? task.tags.map(String) : [];
  return (
    tags.includes('issue-manager') ||
    task.created_by === 'issue-manager-automation' ||
    String(task.title || '').startsWith('[Issue Manager]') ||
    String(task.title || '').startsWith('[Security]')
  );
}

// ----------------------------------------------------------------------------
// Settling: an issue to-do is open only while its issue is
// ----------------------------------------------------------------------------
//
// The automation opened a to-do for every alert and nothing ever closed one.
// Resolving the issue left its to-do on the board, so by 2026-12-06 there were
// 112 open issue to-dos for 6 open issues. The rule now: a to-do the Issue
// Manager made stays open only while an unresolved issue links to it. When the
// issue is resolved, or leaves the feed, the to-do is archived; if the issue
// comes back, the same to-do is reopened rather than a second one made.

/** Marks a to-do the Issue Manager archived by itself, so only those are reopened. */
const SETTLED_AT_FIELD = 'issue_settled_at';

const OPEN_TASK_STATUSES = new Set(['new', 'in_progress']);
// An unconditional write from an earlier scan could undo a newer approval request.
async function saveCurrent(id: string, current: RawKvTask, next: RawKvTask) {
  const field = typeof current.updated_at === 'string' ? 'updated_at' : 'status';
  return taskRepo.putIf(id, next, field, String(current[field]));
}

/**
 * A to-do the Issue Manager itself created. Narrower than `isIssueManagerTask`
 * on purpose: a title someone typed that happens to start with "[Security]" is
 * that person's task, and must not be archived for lack of a linked issue.
 */
export function isIssueManagerOwnedTask(task: Record<string, unknown>): boolean {
  const tags = Array.isArray(task.tags) ? task.tags.map(String) : [];
  return tags.includes('issue-manager') || task.created_by === 'issue-manager-automation';
}

function settledTask(task: RawKvTask, now: Date): RawKvTask {
  const timestamp = now.toISOString();
  return { ...task, status: 'archived', updated_at: timestamp, [SETTLED_AT_FIELD]: timestamp };
}

/**
 * The open Issue Manager to-dos that no unresolved issue links to any more,
 * each already rewritten as archived.
 */
export function settleIssueTasks(
  tasks: RawKvTask[],
  issues: QualityIssue[],
  workflowState: Record<string, QualityIssueWorkflowState>,
  now: Date,
): RawKvTask[] {
  const stillNeeded = new Set<string>();
  for (const issue of issues) {
    if (issue.status === 'resolved') continue;
    const taskId = issue.linkedTaskId || workflowState[issue.fingerprint]?.linkedTaskId;
    if (taskId) stillNeeded.add(taskId);
  }

  return tasks
    .filter(
      (task) =>
        typeof task.id === 'string' &&
        OPEN_TASK_STATUSES.has(String(task.status)) &&
        isIssueManagerOwnedTask(task) &&
        !stillNeeded.has(task.id),
    )
    .map((task) => settledTask(task, now));
}

/**
 * Archive one issue's to-do the moment the issue is resolved from the Issues
 * screen. The automation run does the same for every other way an issue
 * closes; this only saves the wait for the next run.
 */
export async function settleLinkedIssueTask(taskId: string, now = new Date()): Promise<boolean> {
  const task = await taskRepo.get(taskId);
  if (!task || !OPEN_TASK_STATUSES.has(String(task.status)) || !isIssueManagerOwnedTask(task)) {
    return false;
  }
  return saveCurrent(taskId, task, settledTask(task, now));
}

export function getAutomationTaskDueDate(issue: QualityIssue, now: Date): string {
  const hoursByPriority: Record<QualityIssuePriority, number> = {
    critical: 24,
    high: 48,
    medium: 120,
    low: 240,
  };
  const due = new Date(now.getTime() + hoursByPriority[issue.priority] * 60 * 60 * 1000);
  return due.toISOString().slice(0, 10);
}

export function buildAutomationTask(
  issue: QualityIssue,
  alert: QualityIssueAlert,
  now: Date,
  sortOrder: number,
): KvTask {
  const id = crypto.randomUUID();
  const timestamp = now.toISOString();
  const plan = buildQualityIssueTaskPlan(issue, alert);

  return {
    id,
    title: plan.title,
    description: plan.description,
    status: 'new',
    priority: issue.priority,
    due_date: getAutomationTaskDueDate(issue, now),
    is_template: false,
    assignee_initials: null,
    assignee_id: null,
    created_by: 'issue-manager-automation',
    source: { kind: 'issue' },
    created_at: timestamp,
    updated_at: timestamp,
    completed_at: null,
    sort_order: sortOrder,
    reminder_frequency: issue.priority === 'critical' || issue.priority === 'high' ? 'daily' : null,
    last_reminder_sent: null,
    tags: [...new Set([...plan.tags, 'automated-alert'])],
    category: 'internal',
  };
}

export async function saveIssueTaskChecklist(
  taskId: string,
  issue: QualityIssue,
  alert: QualityIssueAlert,
): Promise<void> {
  const plan = buildQualityIssueTaskPlan(issue, alert);
  await taskChecklists.replace(taskId, buildTaskChecklist(taskId, plan.checklist));
}

export async function refreshLinkedIssueTask(
  taskId: string,
  issue: QualityIssue,
  alert: QualityIssueAlert,
  now: Date,
): Promise<{ changed: boolean; title?: string }> {
  const existing = await taskRepo.get(taskId);
  if (!existing || !isIssueManagerTask(existing) || isWaiting(existing.status)) {
    return { changed: false };
  }

  const plan = buildQualityIssueTaskPlan(issue, alert);
  // The issue is open again and this is the to-do that was archived when it
  // closed: put it back on the board. One a person archived stays archived.
  const reopen = existing.status === 'archived' && !!existing[SETTLED_AT_FIELD];
  const updated = {
    ...existing,
    ...(reopen ? { status: 'new', completed_at: null, [SETTLED_AT_FIELD]: null } : {}),
    title: plan.title,
    description: plan.description,
    priority: issue.priority,
    due_date: existing.due_date ?? getAutomationTaskDueDate(issue, now),
    reminder_frequency:
      existing.reminder_frequency ??
      (issue.priority === 'critical' || issue.priority === 'high' ? 'daily' : null),
    tags: [
      ...new Set([
        ...(Array.isArray(existing.tags) ? existing.tags.map(String) : []),
        ...plan.tags,
        'automated-alert',
      ]),
    ],
    category: existing.category ?? 'internal',
    updated_at: now.toISOString(),
  };

  if (!(await saveCurrent(taskId, existing, updated))) return { changed: false };
  await taskChecklists.replace(taskId, buildTaskChecklist(taskId, plan.checklist));
  return { changed: true, title: plan.title };
}

export async function runIssueAutomation(
  issues: QualityIssue[],
  workflowState: Record<string, QualityIssueWorkflowState>,
  actorLabel: string,
): Promise<{
  workflowState: Record<string, QualityIssueWorkflowState>;
  automation: QualityIssueAutomationRun;
  changed: boolean;
}> {
  const now = new Date();
  const alerts = getQualityIssueAutomationAlerts(issues, now);
  const alertsByFingerprint = alerts.reduce<Record<string, QualityIssueAlert[]>>((acc, alert) => {
    acc[alert.fingerprint] = [...(acc[alert.fingerprint] || []), alert];
    return acc;
  }, {});
  const nextWorkflowState = { ...workflowState };
  const allTasks = await loadAllTasks();
  let nextSortOrder = nextTaskSortOrder(allTasks);
  let tasksCreated = 0;
  let tasksLinked = 0;
  let changed = false;

  for (const issue of issues) {
    const issueAlerts = alertsByFingerprint[issue.fingerprint] || [];
    if (issueAlerts.length === 0) continue;

    const existingWorkflow = nextWorkflowState[issue.fingerprint];
    const primaryAlert = [...issueAlerts].sort(
      (a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical'),
    )[0];

    const linkedTaskId = issue.linkedTaskId || existingWorkflow?.linkedTaskId;
    if (linkedTaskId) {
      const refreshedTask = await refreshLinkedIssueTask(linkedTaskId, issue, primaryAlert, now);
      if (refreshedTask.changed) {
        changed = true;
        nextWorkflowState[issue.fingerprint] = mergeWorkflowState(
          existingWorkflow,
          {
            fingerprint: issue.fingerprint,
            linkedTaskId,
            linkedTaskTitle:
              refreshedTask.title || issue.linkedTaskTitle || existingWorkflow?.linkedTaskTitle,
            status: existingWorkflow?.status || issue.status,
            statusNote: existingWorkflow?.statusNote
              ? undefined
              : buildQualityIssueTaskPlan(issue, primaryAlert).statusNote,
          },
          actorLabel,
        );
      }
      tasksLinked += 1;
      continue;
    }

    const taskPlan = buildQualityIssueTaskPlan(issue, primaryAlert);
    const task = buildAutomationTask(issue, primaryAlert, now, nextSortOrder);
    nextSortOrder += 1;

    await kv.set(taskKey(task.id), task);
    await saveIssueTaskChecklist(task.id, issue, primaryAlert);
    tasksCreated += 1;
    tasksLinked += 1;
    changed = true;

    nextWorkflowState[issue.fingerprint] = mergeWorkflowState(
      existingWorkflow,
      {
        fingerprint: issue.fingerprint,
        linkedTaskId: task.id,
        linkedTaskTitle: task.title,
        status: existingWorkflow?.status || issue.status,
        statusNote: existingWorkflow?.statusNote ? undefined : taskPlan.statusNote,
      },
      actorLabel,
    );
  }

  // Close the to-dos whose issue is resolved or gone. `allTasks` was read
  // before this run created or reopened anything, and neither of those can be
  // a to-do without an open issue, so the list is still right for this.
  const settled = settleIssueTasks(allTasks, issues, nextWorkflowState, now);
  const snapshot = new Map(allTasks.map((t) => [t.id, t]));
  let tasksArchived = 0;
  for (let start = 0; start < settled.length; start += 8) {
    const saved = await Promise.all(
      settled.slice(start, start + 8).map((t) => saveCurrent(String(t.id), snapshot.get(t.id)!, t)),
    );
    tasksArchived += saved.filter(Boolean).length;
  }

  const automation: QualityIssueAutomationRun = {
    runAt: now.toISOString(),
    runBy: actorLabel,
    activeAlerts: alerts.length,
    criticalAlerts: alerts.filter((alert) => alert.severity === 'critical').length,
    tasksCreated,
    tasksLinked,
    tasksArchived,
    alerts,
  };

  await kv.set(AUTOMATION_STATE_KEY, automation);

  return { workflowState: nextWorkflowState, automation, changed };
}
