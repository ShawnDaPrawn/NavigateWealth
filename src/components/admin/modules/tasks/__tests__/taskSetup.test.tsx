import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskSetup } from '../components/TaskSetup';
import { isTask, isTaskStatus, isTaskPriority, isTaskCategory } from '../types';

it('copies the full migration with task constraints accepted by runtime validators', async () => {
  const writeText = vi.fn(async (_sql: string) => {});
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    render(<TaskSetup />);
    fireEvent.click(screen.getByText('Copy SQL'));
    expect(await screen.findByText('Copied!')).toBeTruthy();
    const sql = writeText.mock.calls[0][0];
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.tasks');
    expect(sql).toContain('ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('CREATE TRIGGER tasks_completed_at_trigger');
    const guards = { status: isTaskStatus, priority: isTaskPriority, category: isTaskCategory };
    for (const [field, accepts] of Object.entries(guards)) {
      const values = sql
        .match(new RegExp(field + ' IN \\(([^)]+)\\)'))?.[1]
        .split(',')
        .map((value) => value.trim().replaceAll("'", ''));
      expect(values).toHaveLength(4);
      expect(values?.every(accepts)).toBe(true);
      expect(accepts('unknown')).toBe(false);
    }
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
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
