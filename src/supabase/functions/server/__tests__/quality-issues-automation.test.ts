/**
 * Issue Manager to-dos: open only while their issue is.
 *
 * The automation used to open a to-do for every alert and never close one, so
 * resolving an issue left its to-do on the task board (112 of them for 6 open
 * issues on 2026-12-06). These tests pin the rule that replaced it.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/quality-issues-automation.test.ts
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { kvStore } = await import('./helpers/contract-harness.ts');
const { runIssueAutomation, settleIssueTasks, settleLinkedIssueTask, isIssueManagerOwnedTask } =
  await import('../quality-issues-automation.ts');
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
  it('reports failure when the task was written but its generated steps were not', async () => {
    const { set } = await import('../kv_store.tsx');
    vi.mocked(set)
      .mockImplementationOnce(async (key, value) => {
        kvStore.set(key, value);
      })
      .mockRejectedValueOnce(new Error('checklist unavailable'));
    await expect(runIssueAutomation([issue()], {}, 'quality-feed')).rejects.toThrow(
      'checklist unavailable',
    );
    expect([...kvStore.keys()].filter((key) => key.startsWith('task:'))).toHaveLength(1);
    expect([...kvStore.keys()].some((key) => key.startsWith('task_checklist:'))).toBe(false);
  });

  it('writes the generated steps on create and replaces them under the same task ID on refresh', async () => {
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
    expect(kvStore.get(key)).toEqual(generated);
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
