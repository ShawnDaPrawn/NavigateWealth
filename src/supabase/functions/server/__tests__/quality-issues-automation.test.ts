/**
 * Issue Manager to-dos: open only while their issue is.
 *
 * The automation used to open a to-do for every alert and never close one, so
 * resolving an issue left its to-do on the task board (112 of them for 6 open
 * issues on 2026-12-06). These tests pin the rule that replaced it.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/quality-issues-automation.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AUTOMATION_STATE_KEY } from '../quality-issues-normalize.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ from: () => ({ insert }) }),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { kvStore } = await import('./helpers/contract-harness.ts');
const insert = vi.fn(async (rows: { key: string; value: unknown }[]) => {
  if (rows.some(({ key }) => kvStore.has(key))) return { error: { code: '23505' } };
  for (const { key, value } of rows) kvStore.set(key, structuredClone(value));
  return { error: null };
});
const {
  mergeWorkflowState,
  reopenRecurringWorkflows,
  runIssueAutomation,
  settleIssueTasks,
  settleLinkedIssueTask,
  isIssueManagerOwnedTask,
} = await import('../quality-issues-automation.ts');
type QualityIssue = import('../../../../shared/quality/qualityIssues.ts').QualityIssue;
type Workflow = import('../../../../shared/quality/qualityIssues.ts').QualityIssueWorkflowState;

const NOW = new Date('2026-12-06T08:00:00.000Z');

function issue(overrides: Partial<QualityIssue> = {}): QualityIssue {
  return {
    id: 'issue-1',
    source: 'audit',
    category: 'security',
    priority: 'high',
    fingerprint: 'fp-1',
    severity: 'warning',
    status: 'open',
    title: 'glob has moderate vulnerability risk',
    message: 'Depends on vulnerable glob',
    firstSeenAt: '2026-12-06T01:00:00.000Z',
    lastSeenAt: '2026-12-06T01:00:00.000Z',
    occurrences: 1,
    packageName: 'glob',
    fixAvailable: true,
    ...overrides,
  } as QualityIssue;
}

function task(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `[Security] ${id}`,
    status: 'new',
    priority: 'high',
    created_by: 'issue-manager-automation',
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    sort_order: 0,
    tags: ['issue-manager', 'security'],
    ...overrides,
  };
}

function workflow(fingerprint: string, overrides: Partial<Workflow> = {}): Workflow {
  return { fingerprint, status: 'open', ...overrides } as Workflow;
}

const stored = (id: string) => kvStore.get(`task:${id}`) as Record<string, unknown> | undefined;

beforeEach(() => {
  kvStore.clear();
});

describe('settleIssueTasks', () => {
  it('archives the to-do of a resolved issue and keeps the one of an open issue', () => {
    const settled = settleIssueTasks(
      [task('t-open'), task('t-resolved')],
      [
        issue({ fingerprint: 'fp-open', linkedTaskId: 't-open' }),
        issue({ fingerprint: 'fp-resolved', status: 'resolved', linkedTaskId: 't-resolved' }),
      ],
      {},
      NOW,
    );

    expect(settled.map((t) => t.id)).toEqual(['t-resolved']);
    expect(settled[0]).toMatchObject({
      status: 'archived',
      updated_at: NOW.toISOString(),
      issue_settled_at: NOW.toISOString(),
    });
  });

  it('archives a to-do whose issue has left the feed altogether', () => {
    const settled = settleIssueTasks([task('t-orphan')], [], {}, NOW);
    expect(settled.map((t) => t.id)).toEqual(['t-orphan']);
  });

  it('reads the link from the workflow when the issue row does not carry it', () => {
    const settled = settleIssueTasks(
      [task('t-linked')],
      [issue({ fingerprint: 'fp-1' })],
      { 'fp-1': workflow('fp-1', { linkedTaskId: 't-linked' }) },
      NOW,
    );
    expect(settled).toEqual([]);
  });

  it('touches only open to-dos the Issue Manager made', () => {
    const settled = settleIssueTasks(
      [
        task('t-done', { status: 'completed' }),
        task('t-archived', { status: 'archived' }),
        // Someone's own task whose title merely looks the part.
        task('t-human', { created_by: 'user-7', tags: ['compliance'] }),
        task('t-doing', { status: 'in_progress' }),
      ],
      [],
      {},
      NOW,
    );
    expect(settled.map((t) => t.id)).toEqual(['t-doing']);
    expect(isIssueManagerOwnedTask(task('t-human', { created_by: 'user-7', tags: [] }))).toBe(
      false,
    );
  });
});

describe('settleLinkedIssueTask', () => {
  it('archives the to-do when its issue is resolved from the Issues screen', async () => {
    kvStore.set('task:t-1', task('t-1'));
    expect(await settleLinkedIssueTask('t-1', NOW)).toBe(true);
    expect(stored('t-1')).toMatchObject({
      status: 'archived',
      issue_settled_at: NOW.toISOString(),
    });
  });

  it('leaves a finished to-do, a missing one and a person’s own task alone', async () => {
    kvStore.set('task:t-done', task('t-done', { status: 'completed' }));
    kvStore.set('task:t-human', task('t-human', { created_by: 'user-7', tags: [] }));
    expect(await settleLinkedIssueTask('t-done', NOW)).toBe(false);
    expect(await settleLinkedIssueTask('t-human', NOW)).toBe(false);
    expect(await settleLinkedIssueTask('t-missing', NOW)).toBe(false);
    expect(stored('t-done')?.status).toBe('completed');
    expect(stored('t-human')?.status).toBe('new');
  });
});

describe('runIssueAutomation', () => {
  it('creates neither row if the task and checklist cannot be saved together', async () => {
    insert.mockResolvedValueOnce({ error: { code: 'capacity' } });
    await expect(runIssueAutomation([issue()], {}, 'quality-feed')).rejects.toThrow(
      'Failed to create task and checklist',
    );
    expect(kvStore.size).toBe(0);
  });

  it('leaves completed checklist steps untouched on refresh', async () => {
    const result = await runIssueAutomation([issue()], {}, 'quality-feed');
    const id = result.workflowState['fp-1']?.linkedTaskId;
    expect(id).toBeTruthy();
    const key = 'task_checklist:' + id;
    const generated = kvStore.get(key) as { id: string; text: string; completed: boolean }[];
    expect(generated.length).toBeGreaterThan(0);
    generated.forEach((step, index) => {
      expect(step).toEqual({
        id: id + '-issue-step-' + (index + 1),
        text: expect.any(String),
        completed: false,
      });
    });

    kvStore.set(key, [{ ...generated[0], completed: true }]);
    const refreshed = await runIssueAutomation([issue()], result.workflowState, 'quality-feed');
    expect(refreshed.automation.tasksCreated).toBe(0);
    expect(kvStore.get(key)).toEqual([{ ...generated[0], completed: true }]);
    expect([...kvStore.keys()].filter((k) => k.startsWith('task_checklist:'))).toEqual([key]);
  });

  it('archives to-dos of resolved and vanished issues and reports the count', async () => {
    kvStore.set('task:t-open', task('t-open'));
    kvStore.set('task:t-resolved', task('t-resolved'));
    kvStore.set('task:t-orphan', task('t-orphan'));
    kvStore.set('task:t-human', task('t-human', { created_by: 'user-7', tags: [] }));

    const result = await runIssueAutomation(
      [
        issue({ fingerprint: 'fp-open', linkedTaskId: 't-open' }),
        issue({ fingerprint: 'fp-resolved', status: 'resolved', linkedTaskId: 't-resolved' }),
      ],
      {
        'fp-open': workflow('fp-open', { linkedTaskId: 't-open' }),
        'fp-resolved': workflow('fp-resolved', { status: 'resolved', linkedTaskId: 't-resolved' }),
      },
      'quality-feed',
    );

    expect(result.automation.tasksArchived).toBe(2);
    expect(stored('t-open')?.status).toBe('new');
    expect(stored('t-resolved')?.status).toBe('archived');
    expect(stored('t-orphan')?.status).toBe('archived');
    expect(stored('t-human')?.status).toBe('new');
  });

  it('does not refresh, duplicate or archive a waiting issue', async () => {
    const held = task('t-1', { status: 'awaiting_approval' });
    kvStore.set('task:t-1', held);
    const result = await runIssueAutomation([issue({ linkedTaskId: 't-1' })], {}, 'quality-feed');
    expect(result.automation.tasksCreated).toBe(0);
    expect(await settleLinkedIssueTask('t-1')).toBe(false);
    expect(stored('t-1')).toEqual(held);
  });

  it('reopens the same to-do when its issue comes back, instead of making another', async () => {
    kvStore.set(
      'task:t-1',
      task('t-1', { status: 'archived', issue_settled_at: '2026-12-01T00:00:00.000Z' }),
    );

    const result = await runIssueAutomation(
      [issue({ fingerprint: 'fp-1', linkedTaskId: 't-1' })],
      { 'fp-1': workflow('fp-1', { linkedTaskId: 't-1' }) },
      'quality-feed',
    );

    expect(result.automation.tasksCreated).toBe(0);
    expect(result.automation.tasksArchived).toBe(0);
    expect(stored('t-1')).toMatchObject({ status: 'new', issue_settled_at: null });
    expect([...kvStore.keys()].filter((key) => key.startsWith('task:'))).toEqual(['task:t-1']);
  });

  it('leaves a to-do a person archived archived, even while its issue is open', async () => {
    kvStore.set('task:t-1', task('t-1', { status: 'archived' }));

    await runIssueAutomation(
      [issue({ fingerprint: 'fp-1', linkedTaskId: 't-1' })],
      { 'fp-1': workflow('fp-1', { linkedTaskId: 't-1' }) },
      'quality-feed',
    );

    expect(stored('t-1')?.status).toBe('archived');
  });

  it('still opens a to-do for a new alert', async () => {
    const result = await runIssueAutomation([issue()], {}, 'quality-feed');
    expect(result.automation.tasksCreated).toBe(1);
    expect(result.automation.tasksArchived).toBe(0);
    const created = [...kvStore.entries()].find(([key]) => key.startsWith('task:'));
    expect(created?.[1]).toMatchObject({ status: 'new', created_by: 'issue-manager-automation' });
  });
});

describe('issue workflow refresh', () => {
  const now = '2026-03-04T12:00:00.000Z';
  const failure: QualityIssue = {
    id: 'one',
    fingerprint: 'checkout',
    title: 'Checkout timed out',
    message: 'Timeout',
    source: 'runtime-server',
    category: 'runtime',
    priority: 'critical',
    severity: 'error',
    status: 'open',
    firstSeenAt: now,
    lastSeenAt: now,
    occurrences: 1,
  };

  beforeEach(() => {
    vi.useFakeTimers().setSystemTime(new Date(now));
    kvStore.clear();
  });
  afterEach(() => vi.useRealTimers());

  it('creates one task per issue, records each alert, and skips resolved or in-target issues', async () => {
    kvStore.set('task:existing', { status: 'new', sort_order: 5 });
    const { automation, workflowState } = await runIssueAutomation(
      [
        { ...failure, firstSeenAt: '2026-02-20T09:00:00Z' },
        {
          ...failure,
          fingerprint: 'upgrade',
          source: 'audit',
          category: 'security',
          priority: 'low',
          fixAvailable: true,
          packageName: 'example',
          fixVersion: '2.0.1',
        },
        { ...failure, fingerprint: 'closed', status: 'resolved' },
        { ...failure, fingerprint: 'recent', priority: 'medium' },
      ],
      {},
      'scheduler',
    );

    expect(automation).toMatchObject({
      runAt: now,
      runBy: 'scheduler',
      activeAlerts: 3,
      criticalAlerts: 2,
      tasksCreated: 2,
      tasksLinked: 2,
    });
    expect(kvStore.get(AUTOMATION_STATE_KEY)).toEqual(automation);
    expect(Object.keys(workflowState)).toEqual(['checkout', 'upgrade']);
    expect(kvStore.get('task:' + workflowState.checkout.linkedTaskId)).toMatchObject({
      priority: 'critical',
      status: 'new',
      due_date: '2026-03-05',
      reminder_frequency: 'daily',
      sort_order: 6,
    });
    const upgradeId = workflowState.upgrade.linkedTaskId;
    expect(kvStore.get('task:' + upgradeId)).toMatchObject({
      title: expect.stringContaining('Upgrade example to 2.0.1'),
      due_date: '2026-03-14',
      reminder_frequency: null,
      sort_order: 7,
    });
    expect(kvStore.get('task_checklist:' + upgradeId)).toContainEqual(
      expect.objectContaining({
        text: expect.stringContaining('2.0.1'),
        completed: false,
      }),
    );
  });

  it('refreshes an automated task without discarding staff notes, progress, or custom steps', async () => {
    const first = await runIssueAutomation([failure], {}, 'scheduler');
    const state = first.workflowState.checkout;
    const id = state.linkedTaskId!;
    const key = 'task_checklist:' + id;
    const steps = kvStore.get(key) as { id: string; text: string; completed: boolean }[];
    steps[0].completed = true;
    steps.push({ id: 'manual', text: 'Call the adviser', completed: false });
    const updated = await runIssueAutomation(
      [{ ...failure, message: 'Second timeout' }],
      { checkout: { ...state, statusNote: 'Investigating', ownerName: 'Kim' } },
      'scheduler',
    );
    expect(updated.automation).toMatchObject({ tasksCreated: 0, tasksLinked: 1 });
    expect(updated.workflowState.checkout).toMatchObject({
      linkedTaskId: id,
      ownerName: 'Kim',
      statusNote: 'Investigating',
    });
    expect(kvStore.get('task:' + id)).toMatchObject({
      description: expect.stringContaining('Second timeout'),
    });
    expect(kvStore.get(key)).toEqual(steps);
  });

  it('repairs legacy managed tasks without overwriting a deliberately cleared checklist', async () => {
    const issue = { ...failure, linkedTaskId: 'legacy' };
    kvStore.set('task:legacy', { status: 'new', title: '[Issue Manager] Investigate' });
    await runIssueAutomation([issue], {}, 'scheduler');
    expect(kvStore.get('task_checklist:legacy')).toContainEqual(
      expect.objectContaining({ completed: false }),
    );
    kvStore.set('task_checklist:legacy', []);
    await runIssueAutomation([issue], {}, 'scheduler');
    expect(kvStore.get('task_checklist:legacy')).toEqual([]);
  });

  it('does not rewrite a manually linked staff task or its checklist', async () => {
    const task = { title: 'Follow up with the client', tags: ['service'] };
    kvStore.set('task:staff', task);
    const result = await runIssueAutomation(
      [{ ...failure, linkedTaskId: 'staff' }],
      {},
      'scheduler',
    );
    expect(result.changed).toBe(false);
    expect(result.automation.tasksCreated).toBe(0);
    expect(kvStore.get('task:staff')).toEqual(task);
    expect(kvStore.has('task_checklist:staff')).toBe(false);
  });

  it('reopens only a newer occurrence and records one regression per resolution', () => {
    const resolved = mergeWorkflowState(
      undefined,
      { fingerprint: 'checkout', status: 'resolved', resolutionEvidence: 'Verified' },
      'Kim',
    );
    expect(reopenRecurringWorkflows([failure], { checkout: resolved }).changed).toBe(false);
    const later = { ...failure, lastSeenAt: '2026-03-04T12:00:01.000Z' };
    const { workflowState, changed } = reopenRecurringWorkflows([later], { checkout: resolved });
    expect(changed).toBe(true);
    expect(workflowState.checkout).toMatchObject({
      status: 'open',
      regressionCount: 1,
      reopenedAt: later.lastSeenAt,
      reopenedFromResolvedAt: now,
      resolvedAt: undefined,
      acknowledgedAt: undefined,
      resolutionEvidence: 'Verified',
    });
    expect(reopenRecurringWorkflows([later], workflowState).changed).toBe(false);
    expect(resolved.status).toBe('resolved');
  });

  it('does not publish a successful run on a conflicting task', async () => {
    insert.mockResolvedValueOnce({ error: { code: '23505' } });
    await expect(runIssueAutomation([failure], {}, 'scheduler')).rejects.toThrow('already exists');
    expect(kvStore.has(AUTOMATION_STATE_KEY)).toBe(false);
  });
});
