import { expect, it } from 'vitest';
import { WAITING_STATUSES, isTask, isTaskCategory, isTaskPriority, isTaskStatus } from '../types';

// The server accepts the same words (`tasks-validation.ts`).
it.each([
  ['status', isTaskStatus, ['new', 'in_progress', ...WAITING_STATUSES, 'completed', 'archived']],
  ['priority', isTaskPriority, ['low', 'medium', 'high', 'critical']],
  ['category', isTaskCategory, ['client', 'compliance', 'application', 'internal']],
] as const)('knows every %s, and no other word', (_field, accepts, values) => {
  expect(values.filter((value) => !accepts(value))).toEqual([]);
  expect(accepts('unknown')).toBe(false);
  expect(accepts(null)).toBe(false);
});

it('rejects malformed task imports while accepting valid identifiers and enum values', () => {
  const task = {
    id: 'task-1',
    title: 'Review mandate',
    status: 'in_progress',
    priority: 'critical',
  };
  expect(isTask(task)).toBe(true);
  for (const invalid of [
    null,
    7,
    { ...task, id: 1 },
    { ...task, status: 'working' },
    { ...task, priority: 'urgent' },
  ]) {
    expect(isTask(invalid)).toBe(false);
  }
});
