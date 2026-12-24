/**
 * The "From" line. A stored source wins; older tasks are read from their
 * author and tags, which each automatic path has always set.
 */
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => undefined } };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../email-service.ts', () => ({
  isEmailConfigured: () => false,
  getFooterSettings: async () => ({}),
  createEmailTemplate: (content: string) => content,
  sendEmail: async () => false,
}));
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({ createClient: () => ({}) }));

import { COMPLIANCE_TASK_AUTHOR } from '../compliance-notify.ts';
import { buildAutomationTask } from '../quality-issues-automation.ts';
import { normaliseTask } from '../task-normalisation.ts';
import { taskSource } from '../task-source.ts';
import type { RawKvTask } from '../tasks-types.ts';
import { ADVISER_REQUEST_TASK_AUTHOR } from '../vasco-adviser-request.ts';

describe('where a task came from', () => {
  it('keeps a stored source and drops anything else stored with it', () => {
    expect(taskSource({ source: { kind: 'note', ref: 'n1', extra: 1 }, tags: ['email'] })).toEqual({
      kind: 'note',
      ref: 'n1',
    });
    expect(taskSource({ source: { kind: 'copy', ref: '' } })).toEqual({ kind: 'copy' });
    // The agent that made it is shown; the conversation stays on the server.
    expect(
      taskSource({ source: { kind: 'email', ref: 'mail', thread: 'talk', agent: 'Claude' } }),
    ).toEqual({ kind: 'email', ref: 'mail', agent: 'Claude' });
    expect(taskSource({ source: { kind: 'agent', agent: 7 } })).toEqual({ kind: 'agent' });
  });

  it('reads older tasks from the author each automatic path writes', () => {
    expect(taskSource({ created_by: ADVISER_REQUEST_TASK_AUTHOR })).toEqual({ kind: 'ask_vasco' });
    expect(taskSource({ created_by: COMPLIANCE_TASK_AUTHOR })).toEqual({ kind: 'compliance' });
    const issue = buildAutomationTask(
      { priority: 'low', fingerprint: 'f' } as never,
      {} as never,
      new Date('2026-12-01T00:00:00Z'),
      0,
    );
    const { source: _stored, ...legacy } = issue;
    expect(taskSource(legacy as Record<string, unknown>)).toEqual({ kind: 'issue' });
    expect(issue.source).toEqual({ kind: 'issue' });
  });

  it('reads the email routine and note conversions from their tags', () => {
    expect(taskSource({ created_by: '', tags: ['email', 'outlook:abc'] })).toEqual({
      kind: 'email',
    });
    expect(taskSource({ createdBy: 'staff-1', tags: ['from-note'] })).toEqual({ kind: 'note' });
    // A person who tags their own task "email" did not get it from the routine.
    expect(taskSource({ created_by: 'staff-1', tags: ['email'] })).toEqual({ kind: 'manual' });
  });

  it('calls anything else manual, including a source it does not know', () => {
    expect(taskSource({})).toEqual({ kind: 'manual' });
    expect(taskSource({ source: { kind: 'fax' }, created_by: 'toString' })).toEqual({
      kind: 'manual',
    });
  });

  it('is on every task the board reads', () => {
    expect(normaliseTask({ id: 't', tags: ['email'] } as unknown as RawKvTask).source).toEqual({
      kind: 'email',
    });
  });
});
