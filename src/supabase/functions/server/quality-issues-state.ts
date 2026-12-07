/**
 * Quality-issue state assembly: loading the stored snapshot/workflow/feeds,
 * building the combined current snapshot, and running automation over it.
 * Moved verbatim from quality-issues-routes.ts.
 */
import * as kv from './kv_store.tsx';
import { createKvRepository } from './repositories/kv-repository.ts';
import { createModuleLogger } from './stderr-logger.ts';
import {
  applyQualityIssueWorkflow,
  coalesceQualityIssuesByFingerprint,
  createEmptyQualityIssueSnapshot,
  summarizeQualityIssues,
  type QualityIssueAutomationRun,
  type QualityIssue,
  type QualityIssueSnapshot,
  type QualityIssueWorkflowState,
} from '../../../shared/quality/qualityIssues.ts';
import { getRuntimeServerIssues } from './quality-issues-runtime-server.ts';
import {
  AUTOMATION_STATE_KEY,
  ISSUE_WORKFLOW_KEY,
  LATEST_SNAPSHOT_KEY,
  RUNTIME_CLIENT_ISSUES_KEY,
  RUNTIME_CLIENT_PUBLIC_KEY_PREFIX,
  RUNTIME_CLIENT_USER_KEY_PREFIX,
  mergeLegacyIssueList,
  CSP_VIOLATION_KEY_PREFIX,
  SECURITY_FEED_ISSUES_KEY,
  normalizeAutomationRun,
  normalizeIssue,
  normalizeWorkflowMap,
} from './quality-issues-normalize.ts';
import { reopenRecurringWorkflows, runIssueAutomation } from './quality-issues-automation.ts';
import { foldMergedIssues, type IssueMergeMap } from '../../../shared/quality/issueMerges.ts';
import { loadIssueMergesOrNone } from './quality-issue-merges.ts';
import {
  loadReleaseRegister,
  withFixReleases,
  withRegisteredReleases,
  type ReleaseRegister,
} from './quality-issues-releases.ts';

const log = createModuleLogger('quality-issues');

/** See the note in csp-report-routes.ts: this namespace goes through the repository. */
const cspViolationsRepo = createKvRepository<QualityIssue>(CSP_VIOLATION_KEY_PREFIX);
const publicRuntimeRepo = createKvRepository<QualityIssue>(RUNTIME_CLIENT_PUBLIC_KEY_PREFIX);
const userRuntimeRepo = createKvRepository<QualityIssue>(RUNTIME_CLIENT_USER_KEY_PREFIX);

export async function loadQualityIssueState(): Promise<{
  baseSnapshot: QualityIssueSnapshot;
  baseRuntimeIssues: QualityIssue[];
  baseSecurityFeedIssues: QualityIssue[];
  workflowState: Record<string, QualityIssueWorkflowState>;
  automation?: QualityIssueAutomationRun;
  releaseRegister: ReleaseRegister;
  merges: IssueMergeMap;
}> {
  const snapshot = (await kv.get(LATEST_SNAPSHOT_KEY)) as QualityIssueSnapshot | null;
  const runtimeIssues = mergeLegacyIssueList(
    await userRuntimeRepo.listAll('quality dashboard snapshot'),
    (await kv.get(RUNTIME_CLIENT_ISSUES_KEY)) as QualityIssue[] | null,
  );
  const securityFeedIssues = (await kv.get(SECURITY_FEED_ISSUES_KEY)) as QualityIssue[] | null;
  // CSP violations live one row per fingerprint (an unauthenticated endpoint
  // feeds them, and a shared array loses reports when a burst arrives) but
  // belong on the same dashboard — they are security findings about this
  // deployment.
  const cspViolations = await cspViolationsRepo.listAll('quality dashboard snapshot');
  // Server-side runtime errors (source: 'runtime-server') are recorded by the
  // error middleware via quality-issues-runtime-server.ts. Fold them into the
  // runtime bucket so they appear in the dashboard snapshot alongside client
  // errors — coalesceQualityIssuesByFingerprint keeps the two sources distinct.
  const runtimeServerIssues = await getRuntimeServerIssues();
  const publicRuntimeIssues = await publicRuntimeRepo.listAll('quality dashboard snapshot');

  return {
    baseSnapshot: snapshot || createEmptyQualityIssueSnapshot(),
    baseRuntimeIssues: [
      ...runtimeIssues,
      ...runtimeServerIssues,
      ...(Array.isArray(publicRuntimeIssues) ? publicRuntimeIssues.filter(Boolean) : []),
    ],
    baseSecurityFeedIssues: [
      ...(Array.isArray(securityFeedIssues) ? securityFeedIssues : []),
      ...(Array.isArray(cspViolations) ? cspViolations : []),
    ],
    workflowState: normalizeWorkflowMap(await kv.get(ISSUE_WORKFLOW_KEY)),
    automation: normalizeAutomationRun(await kv.get(AUTOMATION_STATE_KEY)),
    releaseRegister: await loadReleaseRegister(),
    merges: await loadIssueMergesOrNone(),
  };
}

export async function buildCurrentSnapshot(
  state?: Awaited<ReturnType<typeof loadQualityIssueState>>,
): Promise<{
  snapshot: QualityIssueSnapshot;
  workflowState: Record<string, QualityIssueWorkflowState>;
  state: Awaited<ReturnType<typeof loadQualityIssueState>>;
}> {
  const loadedState = state || (await loadQualityIssueState());
  const register = loadedState.releaseRegister;
  let workflowState = loadedState.workflowState;
  let combinedSnapshot = combineSnapshots(
    loadedState.baseSnapshot,
    loadedState.baseRuntimeIssues,
    loadedState.baseSecurityFeedIssues,
    workflowState,
    register,
    loadedState.merges,
  );
  const recurrence = reopenRecurringWorkflows(
    combinedSnapshot.issues,
    workflowState,
    withFixReleases(workflowState, register),
  );

  if (recurrence.changed) {
    workflowState = recurrence.workflowState;
    await kv.set(ISSUE_WORKFLOW_KEY, workflowState);
    combinedSnapshot = combineSnapshots(
      loadedState.baseSnapshot,
      loadedState.baseRuntimeIssues,
      loadedState.baseSecurityFeedIssues,
      workflowState,
      register,
      loadedState.merges,
    );

    log.warn('Resolved quality issues reopened after recurrence', {
      count: combinedSnapshot.issues.filter((issue) => issue.reopenedAt).length,
    });
  }

  return {
    snapshot: loadedState.automation
      ? { ...combinedSnapshot, automation: loadedState.automation }
      : combinedSnapshot,
    workflowState,
    state: loadedState,
  };
}

export async function runAutomationOnCurrentState(actorLabel: string): Promise<{
  snapshot: QualityIssueSnapshot;
  automation: QualityIssueAutomationRun;
}> {
  const current = await buildCurrentSnapshot();
  const result = await runIssueAutomation(
    current.snapshot.issues,
    current.workflowState,
    actorLabel,
  );

  if (result.changed) {
    await kv.set(ISSUE_WORKFLOW_KEY, result.workflowState);
  }

  const refreshedSnapshot = combineSnapshots(
    current.state.baseSnapshot,
    current.state.baseRuntimeIssues,
    current.state.baseSecurityFeedIssues,
    result.workflowState,
    current.state.releaseRegister,
    current.state.merges,
  );

  return {
    snapshot: { ...refreshedSnapshot, automation: result.automation },
    automation: result.automation,
  };
}

export function combineSnapshots(
  ciSnapshot: QualityIssueSnapshot,
  runtimeIssues: QualityIssue[],
  securityFeedIssues: QualityIssue[],
  workflowState: Record<string, QualityIssueWorkflowState>,
  releaseRegister: ReleaseRegister = {},
  merges: IssueMergeMap = {},
): QualityIssueSnapshot {
  const now = new Date().toISOString();
  // Each resolution's fix release, worked out for this read only.
  const judgedBy = withFixReleases(workflowState, releaseRegister);
  const ciIssues = Array.isArray(ciSnapshot.issues)
    ? ciSnapshot.issues.map((issue, index) =>
        normalizeIssue(issue as unknown as Record<string, unknown>, index, now),
      )
    : [];
  const normalizedRuntimeIssues = runtimeIssues.map((issue, index) =>
    normalizeIssue(issue as unknown as Record<string, unknown>, index, now),
  );
  const normalizedSecurityIssues = securityFeedIssues.map((issue, index) =>
    normalizeIssue(issue as unknown as Record<string, unknown>, index, now),
  );
  // Merged issues are folded into their primary before the workflow is
  // applied, so the primary's status, owner and notes stand for the group and
  // a sighting of any of them counts as a sighting of the issue.
  const issues = foldMergedIssues(
    coalesceQualityIssuesByFingerprint([
      ...ciIssues,
      ...normalizedRuntimeIssues,
      ...normalizedSecurityIssues,
    ]),
    merges,
  ).map((issue) =>
    applyQualityIssueWorkflow(
      withRegisteredReleases(issue, releaseRegister),
      judgedBy[issue.fingerprint],
    ),
  );

  return {
    ...ciSnapshot,
    generatedAt: now,
    issues,
    summary: summarizeQualityIssues(issues),
  };
}
