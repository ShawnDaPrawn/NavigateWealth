/**
 * issues/api.ts — unit tests
 *
 * Mocks `utils/api/client` so no real HTTP calls are made.
 * Also mocks the shared quality helpers to keep tests deterministic.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type {
  QualityIssue,
  QualityIssueSnapshot,
  QualityIssueWorkflowState,
  QualityIssueWorkflowUpdate,
  QualityIssueAutomationRun,
  QualityIssueSummary,
} from '../types';

// ── Mock api client ──────────────────────────────────────────────────────────
const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
const mockApiPatch = vi.fn();
const mockApiDelete = vi.fn();

vi.mock('../../../../../utils/api/client', () => ({
  api: {
    get: (...a: unknown[]) => mockApiGet(...a),
    post: (...a: unknown[]) => mockApiPost(...a),
    patch: (...a: unknown[]) => mockApiPatch(...a),
    delete: (...a: unknown[]) => mockApiDelete(...a),
  },
}));

// ── Mock TasksAPI ────────────────────────────────────────────────────────────
const mockCreateTask = vi.fn();
const mockSaveChecklist = vi.fn();

vi.mock('../../tasks/api', () => ({
  TasksAPI: {
    createTask: (...a: unknown[]) => mockCreateTask(...a),
    saveChecklist: (...a: unknown[]) => mockSaveChecklist(...a),
  },
}));

// ── Mock shared quality helpers ──────────────────────────────────────────────
vi.mock('../../../../../shared/quality/qualityIssues', () => ({
  applyQualityIssueWorkflow: (issue: QualityIssue, workflow: QualityIssueWorkflowState) => ({
    ...issue,
    ...workflow,
  }),
  createQualityIssueFingerprint: () => 'fp-test',
  inferQualityIssueCategory: () => 'security',
  inferQualityIssuePriority: () => 'high',
  summarizeQualityIssues: (issues: QualityIssue[]) => ({ total: issues.length }),
}));

vi.mock('../../../../../shared/quality/qualityIssueTasks', () => ({
  buildQualityIssueTaskPlan: () => ({
    title: 'Fix issue',
    description: 'Resolve the issue',
    tags: ['security'],
    checklist: ['Step 1', 'Step 2'],
    statusNote: 'Auto-generated',
  }),
}));

// ── Import after mocks ───────────────────────────────────────────────────────
import {
  createInboundFilter,
  createQualityIssueRemediationTask,
  deleteInboundFilter,
  fetchInboundFilters,
  mergeQualityIssue,
  unmergeQualityIssue,
  fetchIssueEvents,
  fetchIssueInsights,
  fetchIssueOverview,
  fetchQualityIssuesSnapshot,
  runQualityIssueAutomation,
  searchIssueEvents,
  updateQualityIssueWorkflow,
} from '../api';

// ── Fixtures ─────────────────────────────────────────────────────────────────
const makeIssue = (overrides: Partial<QualityIssue> = {}): QualityIssue => ({
  id: 'issue-1',
  fingerprint: 'fp-001',
  source: 'audit',
  ruleId: 'rule-1',
  severity: 'error',
  category: 'security',
  priority: 'high',
  status: 'open',
  title: 'Test Issue',
  message: 'Something is wrong',
  filePath: undefined,
  line: undefined,
  column: undefined,
  cvssScore: undefined,
  ownerName: undefined,
  statusNote: undefined,
  resolutionEvidence: undefined,
  firstSeenAt: '2025-01-01T00:00:00Z',
  lastSeenAt: '2025-01-01T00:00:00Z',
  occurrences: 1,
  ...overrides,
});

const makeSnapshot = (overrides: Partial<QualityIssueSnapshot> = {}): QualityIssueSnapshot => ({
  generatedAt: '2025-01-01T00:00:00Z',
  issues: [makeIssue()],
  summary: {
    total: 1,
    open: 1,
    acknowledged: 0,
    resolved: 0,
    critical: 0,
    high: 1,
    medium: 0,
    low: 0,
  } as unknown as QualityIssueSummary,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  mockSaveChecklist.mockResolvedValue(undefined);
});

// ── fetchQualityIssuesSnapshot ────────────────────────────────────────────────
describe('fetchQualityIssuesSnapshot', () => {
  it('returns normalized snapshot on success', async () => {
    const snapshot = makeSnapshot();
    mockApiGet.mockResolvedValue({ success: true, snapshot });

    const result = await fetchQualityIssuesSnapshot();
    expect(mockApiGet).toHaveBeenCalledWith('/quality-issues');
    // normalizeSnapshotForClient re-infers category/priority and recalculates summary
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].category).toBeDefined();
  });

  it('normalizes issues without category/priority', async () => {
    const issue = makeIssue({
      category: undefined as unknown as 'security',
      priority: undefined as unknown as 'high',
    });
    const snapshot = makeSnapshot({ issues: [issue] });
    mockApiGet.mockResolvedValue({ success: true, snapshot });

    const result = await fetchQualityIssuesSnapshot();
    expect(result.issues[0].category).toBe('security'); // from mock
    expect(result.issues[0].priority).toBe('high'); // from mock
  });

  it('propagates errors thrown by the api client', async () => {
    mockApiGet.mockRejectedValue(new Error('API error'));
    await expect(fetchQualityIssuesSnapshot()).rejects.toThrow('API error');
  });

  it('handles empty issues array', async () => {
    const snapshot = makeSnapshot({ issues: [] });
    mockApiGet.mockResolvedValue({ success: true, snapshot });

    const result = await fetchQualityIssuesSnapshot();
    expect(result.issues).toHaveLength(0);
  });
});

// ── updateQualityIssueWorkflow ────────────────────────────────────────────────
describe('fetchIssueOverview', () => {
  it('reads the overview, whatever shape arrives', async () => {
    mockApiGet.mockResolvedValue({
      success: true,
      overview: { 'fp-1': { events24h: 2, events14d: 3, users: 1, daily: [1, 2] } },
    });

    const overview = await fetchIssueOverview();

    expect(mockApiGet).toHaveBeenCalledWith('/quality-issues/overview');
    expect(overview['fp-1'].events14d).toBe(3);
    expect(overview['fp-1'].daily).toHaveLength(14);

    mockApiGet.mockResolvedValue({ success: true });
    expect(await fetchIssueOverview()).toEqual({});
  });
});

describe('fetchIssueInsights', () => {
  it('puts the fingerprint in the address, encoded', async () => {
    mockApiGet.mockResolvedValue({ success: true, insights: { total: 4 } });

    const insights = await fetchIssueInsights('runtime-client:type error:/admin?x=1&y=2');

    expect(mockApiGet).toHaveBeenCalledWith(
      '/quality-issues/insights?fingerprint=runtime-client%3Atype%20error%3A%2Fadmin%3Fx%3D1%26y%3D2',
    );
    expect(insights.total).toBe(4);
    expect(insights.daily).toEqual([]);
  });
});

describe('fetchIssueEvents', () => {
  it('asks for the first page, then for the page before a cursor', async () => {
    mockApiGet.mockResolvedValue({
      success: true,
      events: [{ id: 7, occurredAt: '2026-12-06T10:00:00Z', source: 'runtime-client' }],
      nextBefore: '2026-12-06T10:00:00.000000+00:00_7',
    });

    const first = await fetchIssueEvents('fp 1');
    expect(mockApiGet).toHaveBeenLastCalledWith('/quality-issues/events?fingerprint=fp%201');
    expect(first.events[0].id).toBe('7');

    await fetchIssueEvents('fp 1', first.nextBefore);
    expect(mockApiGet).toHaveBeenLastCalledWith(
      '/quality-issues/events?fingerprint=fp%201&before=2026-12-06T10%3A00%3A00.000000%2B00%3A00_7',
    );
  });
});

describe('searchIssueEvents', () => {
  it('sends the search in the body, never in the address', async () => {
    mockApiPost.mockResolvedValue({
      success: true,
      terms: ['11111111-1111-4111-8111-111111111111'],
      matches: { 'fp-1': { events: 2, lastAt: '2026-12-06T10:00:00Z' }, 'fp-2': { events: 0 } },
    });

    const found = await searchIssueEvents('11111111-1111-4111-8111-111111111111');

    expect(mockApiPost).toHaveBeenCalledWith('/quality-issues/events/search', {
      query: '11111111-1111-4111-8111-111111111111',
    });
    expect(found).toEqual({
      matches: { 'fp-1': { events: 2, lastAt: '2026-12-06T10:00:00Z' } },
      truncated: false,
    });
  });

  it('reads whether the answer was cut short, and nothing else as a yes', async () => {
    mockApiPost.mockResolvedValue({ success: true, matches: {}, truncated: true });
    expect((await searchIssueEvents('safari')).truncated).toBe(true);

    mockApiPost.mockResolvedValue({ success: true, matches: {}, truncated: 'yes' });
    expect((await searchIssueEvents('safari')).truncated).toBe(false);
  });
});

describe('inbound filters', () => {
  it('reads the rules and leaves out anything that is not one', async () => {
    mockApiGet.mockResolvedValue({
      success: true,
      filters: [
        { id: 'a', field: 'message', value: 'Widget bridge', createdAt: '2026-12-06T10:00:00Z' },
        { id: 'b', field: 'message', value: 'x', createdAt: '2026-12-06T10:00:00Z' },
      ],
    });

    const filters = await fetchInboundFilters();

    expect(mockApiGet).toHaveBeenCalledWith('/quality-issues/filters');
    expect(filters.map((filter) => filter.id)).toEqual(['a']);
  });

  it('adds and removes a rule', async () => {
    await createInboundFilter({ field: 'page', value: '/old-calculator' });
    expect(mockApiPost).toHaveBeenCalledWith('/quality-issues/filters', {
      field: 'page',
      value: '/old-calculator',
    });

    await deleteInboundFilter('11111111-1111-4111-8111-111111111111');
    expect(mockApiDelete).toHaveBeenCalledWith(
      '/quality-issues/filters/11111111-1111-4111-8111-111111111111',
    );
  });
});

describe('merging issues', () => {
  it('merges one issue into another and answers with the issue they are shown under', async () => {
    mockApiPost.mockResolvedValue({ success: true, primary: 'fp-root', merged: ['fp-a'] });

    expect(await mergeQualityIssue('fp-a', 'fp-b')).toBe('fp-root');
    expect(mockApiPost).toHaveBeenCalledWith('/quality-issues/merges', {
      from: 'fp-a',
      into: 'fp-b',
    });
  });

  it('falls back to the issue asked for when the answer names none', async () => {
    mockApiPost.mockResolvedValue({ success: true });
    expect(await mergeQualityIssue('fp-a', 'fp-b')).toBe('fp-b');
  });

  it('unmerges an issue', async () => {
    mockApiPost.mockResolvedValue({ success: true });
    await unmergeQualityIssue('fp-a');
    expect(mockApiPost).toHaveBeenCalledWith('/quality-issues/merges/remove', {
      fingerprint: 'fp-a',
    });
  });
});

describe('updateQualityIssueWorkflow', () => {
  it('returns workflow state on success', async () => {
    const workflow: QualityIssueWorkflowState = {
      fingerprint: 'fp-001',
      status: 'acknowledged',
    };
    mockApiPatch.mockResolvedValue({ success: true, workflow });

    const input: QualityIssueWorkflowUpdate = {
      fingerprint: 'fp-001',
      status: 'acknowledged',
    };

    const result = await updateQualityIssueWorkflow(input);
    expect(mockApiPatch).toHaveBeenCalledWith('/quality-issues/workflow', input);
    expect(result).toEqual(workflow);
  });

  it('propagates errors thrown by the api client', async () => {
    mockApiPatch.mockRejectedValue(new Error('Patch failed'));
    await expect(updateQualityIssueWorkflow({ fingerprint: 'fp-001' })).rejects.toThrow(
      'Patch failed',
    );
  });
});

// ── runQualityIssueAutomation ─────────────────────────────────────────────────
describe('runQualityIssueAutomation', () => {
  it('returns automation run and normalized snapshot on success', async () => {
    const automation: QualityIssueAutomationRun = {
      runAt: '2025-01-01T00:00:00Z',
      runBy: 'system',
      activeAlerts: 0,
      criticalAlerts: 0,
      tasksCreated: 0,
      tasksLinked: 0,
      alerts: [],
    };
    const snapshot = makeSnapshot();
    mockApiPost.mockResolvedValue({ success: true, automation, snapshot });

    const result = await runQualityIssueAutomation();
    expect(mockApiPost).toHaveBeenCalledWith('/quality-issues/automation/run', {});
    expect(result.automation).toEqual(automation);
    expect(result.snapshot.issues).toHaveLength(1);
  });

  it('propagates errors thrown by the api client', async () => {
    mockApiPost.mockRejectedValue(new Error('Post failed'));
    await expect(runQualityIssueAutomation()).rejects.toThrow('Post failed');
  });
});

// ── createQualityIssueRemediationTask ─────────────────────────────────────────
describe('createQualityIssueRemediationTask', () => {
  it('creates a task and saves checklist, then updates workflow', async () => {
    const createdTask = {
      id: 'task-1',
      title: 'Fix issue',
      status: 'open',
      priority: 'high',
      category: 'internal',
    };
    const workflow: QualityIssueWorkflowState = {
      fingerprint: 'fp-001',
      status: 'acknowledged',
      linkedTaskId: 'task-1',
      linkedTaskTitle: 'Fix issue',
    };

    mockCreateTask.mockResolvedValue(createdTask);
    mockApiPatch.mockResolvedValue({ success: true, workflow });

    const issue = makeIssue();
    const result = await createQualityIssueRemediationTask(issue);

    expect(mockCreateTask).toHaveBeenCalledOnce();
    expect(mockSaveChecklist).toHaveBeenCalledOnce();
    expect(mockSaveChecklist).toHaveBeenCalledWith(
      'task-1',
      expect.arrayContaining([
        expect.objectContaining({ text: 'Step 1', completed: false }),
        expect.objectContaining({ text: 'Step 2', completed: false }),
      ]),
    );
    expect(result.task).toEqual(createdTask);
    expect(result.workflow).toEqual(workflow);
  });

  it('goes on with the task it made when a later step failed, instead of making a second', async () => {
    const task = { id: 'task-9', title: 'Fix issue' };
    mockCreateTask.mockResolvedValue(task);
    mockSaveChecklist.mockRejectedValueOnce(new Error('Checklist failed'));
    mockApiPatch
      .mockRejectedValueOnce(new Error('Link failed'))
      .mockResolvedValue({ success: true, workflow: { fingerprint: 'fp-9', status: 'open' } });
    const issue = makeIssue({ fingerprint: 'fp-9' });
    await expect(createQualityIssueRemediationTask(issue)).rejects.toThrow('Checklist failed');
    await expect(createQualityIssueRemediationTask(issue)).rejects.toThrow('Link failed');
    expect((await createQualityIssueRemediationTask(issue)).task).toEqual(task);
    expect(mockCreateTask).toHaveBeenCalledOnce();
    // The steps were stored at the second try. Storing them again would undo what was ticked since.
    expect(mockSaveChecklist).toHaveBeenCalledTimes(2);
    // Once it is linked, a new request for the same issue is a new task.
    await createQualityIssueRemediationTask(issue);
    expect(mockCreateTask).toHaveBeenCalledTimes(2);
  });

  it('propagates errors from task creation', async () => {
    mockCreateTask.mockRejectedValue(new Error('Create task failed'));
    await expect(createQualityIssueRemediationTask(makeIssue())).rejects.toThrow(
      'Create task failed',
    );
  });

  it('sets status to acknowledged when issue is open', async () => {
    const createdTask = {
      id: 'task-2',
      title: 'Fix',
      status: 'open',
      priority: 'high',
      category: 'internal',
    };
    const workflow: QualityIssueWorkflowState = { fingerprint: 'fp-001', status: 'acknowledged' };

    mockCreateTask.mockResolvedValue(createdTask);
    mockApiPatch.mockResolvedValue({ success: true, workflow });

    const issue = makeIssue({ status: 'open' });
    await createQualityIssueRemediationTask(issue);

    const patchCall = mockApiPatch.mock.calls[0][1] as QualityIssueWorkflowUpdate;
    expect(patchCall.status).toBe('acknowledged');
  });

  it('preserves existing status when issue is not open', async () => {
    const createdTask = {
      id: 'task-3',
      title: 'Fix',
      status: 'open',
      priority: 'high',
      category: 'internal',
    };
    const workflow: QualityIssueWorkflowState = { fingerprint: 'fp-001', status: 'resolved' };

    mockCreateTask.mockResolvedValue(createdTask);
    mockApiPatch.mockResolvedValue({ success: true, workflow });

    const issue = makeIssue({ status: 'resolved' });
    await createQualityIssueRemediationTask(issue);

    const patchCall = mockApiPatch.mock.calls[0][1] as QualityIssueWorkflowUpdate;
    expect(patchCall.status).toBe('resolved');
  });
});
