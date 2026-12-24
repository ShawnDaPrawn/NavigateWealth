import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { generateApplicationNumber } from '../application-number-utils.ts';
import {
  deprecateApplications,
  getDeprecatedApplications,
  undeprecateApplications,
} from '../applications-service-maintenance.ts';
import {
  buildTaskChecklist,
  getNextTaskSortOrder,
  mergeWorkflowState,
} from '../quality-issues-automation.ts';
import * as prompts from '../prompt-service.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);

beforeEach(() => {
  kvStore.clear();
  vi.useFakeTimers().setSystemTime(new Date('2026-03-04T12:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

it('starts a fresh application sequence each year and increments the highest valid number across gaps', async () => {
  expect(await generateApplicationNumber()).toBe('APP-2026-0001');
  kvStore.set('application:old', { application_number: 'APP-2025-9999' });
  expect(await generateApplicationNumber()).toBe('APP-2026-0001');
  for (const number of ['0042', '0001', 'none'])
    kvStore.set('application:' + number, { application_number: 'APP-2026-' + number });
  kvStore.set('application:draft', {});
  expect(await generateApplicationNumber()).toBe('APP-2026-0043');
});

it('archives only existing applications and restores all original fields without the archive metadata', async () => {
  const original = { id: 'a', user_id: 'one', status: 'pending', profile: { name: 'Example' } };
  kvStore.set('application:a', original);
  kvStore.set('application:b', { id: 'b' });
  expect(await deprecateApplications(['a', 'missing'])).toBe(1);
  expect(await getDeprecatedApplications()).toEqual([
    {
      ...original,
      deprecated: true,
      deprecated_at: '2026-03-04T12:00:00.000Z',
      deprecated_reason: 'Manual deprecation by admin',
    },
  ]);
  expect(await undeprecateApplications(['missing', 'a'])).toBe(1);
  expect(await getDeprecatedApplications()).toEqual([]);
  expect(kvStore.get('application:a')).toEqual(original);
  expect(kvStore.get('application:b')).toEqual({ id: 'b' });
});

it('keeps unapproved prompts out of the active context and audits a rollback as a new publication', async () => {
  const key = ['assistant', 'authenticated'] as const;
  await expect(prompts.publishDraft(...key, 'author')).rejects.toThrow(/No draft/);
  await prompts.ensureSeeded(...key, 'original');
  const first = await prompts.publishDraft(...key, 'author');
  await prompts.setDraftPrompt(...key, 'edited');
  await prompts.ensureSeeded(...key, 'new seed');
  expect(await prompts.getActivePrompt(...key)).toBe('original');
  vi.advanceTimersByTime(1000);
  const second = await prompts.publishDraft(...key, 'reviewer');
  expect(await prompts.getActivePrompt(...key)).toBe('edited');
  expect(await prompts.rollbackToVersion('assistant', 'public', first.id, 'admin')).toBeNull();
  vi.advanceTimersByTime(1000);
  const restored = await prompts.rollbackToVersion(...key, first.id, 'admin');
  expect(restored).toMatchObject({ publishedBy: 'admin', prompt: 'original' });
  expect(await prompts.getActivePrompt(...key)).toBe('original');
  expect(await prompts.getDraftPrompt(...key)).toBe('original');
  expect(await prompts.listVersions(...key)).toEqual([restored, second, first]);
  expect(await prompts.listVersions('assistant', 'public')).toEqual([]);
});

it('preserves the initial acknowledgement through resolution, clearing timestamps on reopening', () => {
  const fingerprint = 'issue';
  const ack = mergeWorkflowState(
    undefined,
    { fingerprint, status: 'acknowledged', ownerName: 'Support' },
    'ops',
  );
  vi.advanceTimersByTime(1000);
  const resolved = mergeWorkflowState(ack, { fingerprint, status: 'resolved' }, 'reviewer');
  expect(resolved).toMatchObject({
    acknowledgedAt: ack.acknowledgedAt,
    resolvedAt: '2026-03-04T12:00:01.000Z',
    ownerName: 'Support',
    workflowUpdatedBy: 'reviewer',
  });
  const reopened = mergeWorkflowState(
    resolved,
    { fingerprint, status: 'open', ownerName: '' },
    'ops',
  );
  expect(reopened).toMatchObject({
    ownerName: undefined,
    resolvedAt: undefined,
    acknowledgedAt: undefined,
  });
});

it('orders automated work within a column across legacy and current sort fields', async () => {
  kvStore.set('task:1', { status: 'new', sort_order: 3 });
  kvStore.set('task:2', { status: 'new', sortOrder: 6 });
  kvStore.set('task:3', { status: 'done', sort_order: 11 });
  expect(await getNextTaskSortOrder()).toBe(7);
  expect(await getNextTaskSortOrder('waiting')).toBe(0);
  expect(buildTaskChecklist('abc', ['Investigate', 'Verify'])).toEqual([
    { id: 'abc-issue-step-1', text: 'Investigate', completed: false },
    { id: 'abc-issue-step-2', text: 'Verify', completed: false },
  ]);
});
