import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Task, TaskSource } from '../../types';
import { TaskOrigin } from '../TaskOrigin';

const show = (source: TaskSource) =>
  render(
    <p>
      <TaskOrigin task={{ created_at: '2026-12-18T09:00:00', source } as Task} name="Shawn" />
    </p>,
  );

it('opens the submission a task was made from', () => {
  const { container } = show({ kind: 'submission', ref: 'sub_1' });
  expect(container.textContent).toContain('Created by Shawn from a submission on 18 Dec 2026');
  expect(screen.getByRole('link', { name: 'Open the submission' }).getAttribute('href')).toBe(
    '?module=submissions&id=sub_1',
  );
});

it('has no link for anything else', () => {
  show({ kind: 'note', ref: 'n1' });
  expect(screen.queryByRole('link')).toBeNull();
});
