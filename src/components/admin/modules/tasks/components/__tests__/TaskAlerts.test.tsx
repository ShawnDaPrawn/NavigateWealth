import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TaskAlerts } from '../TaskAlerts';
import type { Task } from '../../types';

const task = {
  id: 'a',
  title: 'Client file',
  assignee_id: 'me',
  status: 'new',
  updated_at: '2026-12-14T15:00:00Z',
  due_date: '2026-12-15',
} as Task;

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

it('shows open personal roles with South African deadlines in priority order', () => {
  vi.setSystemTime(new Date('2026-12-14T22:10Z'));
  const other = { ...task, assignee_id: 'other' };
  const tasks: Task[] = [
    task,
    other,
    { ...task, status: 'completed' },
    { ...task, is_template: true },
    { ...other, reviewer_id: 'me', id: 'r', due_date: '2026-12-14' },
    { ...other, collaborator_ids: ['me'], id: 'c', due_date: '2026-12-22' },
  ];
  render(<TaskAlerts tasks={tasks} selfId="me" onOpen={vi.fn()} />);
  fireEvent.click(screen.getByText('Alerts (3)'));
  expect(screen.getByRole('dialog').textContent).toMatch(
    /Overdue · Reviewer.*Due today · Assigned to you.*Due 22 Dec · Collaborating/,
  );
});

it('remembers reads per user and resurfaces updates and new deadline stages', () => {
  vi.setSystemTime(new Date('2026-12-14T21:59Z'));
  const onOpen = vi.fn();
  const view = (selfId = 'me', t = task) => (
    <TaskAlerts tasks={[{ ...t, reviewer_id: 'other' }]} selfId={selfId} onOpen={onOpen} />
  );
  const { rerender } = render(view());
  fireEvent.click(screen.getByText('Alerts (1)'));
  fireEvent.click(screen.getByText(task.title));
  expect(onOpen.mock.calls[0][0].id).toBe(task.id);
  expect(JSON.stringify(localStorage)).not.toContain(task.title);
  rerender(view('other'));
  expect(screen.getByText('Alerts (1)')).toBeTruthy();
  rerender(view());
  expect(screen.getByText('Alerts (0)')).toBeTruthy();
  vi.setSystemTime(new Date('2026-12-14T22:00Z'));
  fireEvent(document, new Event('visibilitychange'));
  fireEvent.click(screen.getByText('Alerts (1)'));
  fireEvent.click(screen.getByLabelText('Dismiss ' + task.title));
  expect(screen.getByText('No unread task alerts')).toBeTruthy();
  rerender(view('me', { ...task, updated_at: '2026-12-14T22:01Z' }));
  expect(screen.getByText(/Updated/)).toBeTruthy();
  fireEvent.click(screen.getByText('Mark all read'));
  expect(screen.getByText('Alerts (0)')).toBeTruthy();
  rerender(
    view('me', { ...task, updated_at: '2026-12-14T22:01Z', last_update_at: '2026-12-14T22:02Z' }),
  );
  expect(screen.getByText(/Updated/)).toBeTruthy();
});

it('resurfaces a read task across successive Johannesburg midnights on an idle board', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T21:59:59Z'));
  render(<TaskAlerts tasks={[task]} selfId="me" onOpen={vi.fn()} />);
  fireEvent.click(screen.getByText('Alerts (1)'));
  fireEvent.click(screen.getByText('Mark all read'));
  expect(screen.getByText('Alerts (0)')).toBeTruthy();
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByText(/Due today/)).toBeTruthy();
  fireEvent.click(screen.getByText('Mark all read'));
  act(() => vi.advanceTimersByTime(86400000));
  expect(screen.getByText(/Overdue/)).toBeTruthy();
});

it('identifies blockers and requests approval only from the designated reviewer', () => {
  vi.setSystemTime(new Date('2026-12-14T21:00Z'));
  const request: Task = {
    ...task,
    status: 'awaiting_approval',
    reviewer_id: 'other',
    follow_up_date: '2026-12-17',
    due_date: null,
  };
  const tasks: Task[] = [
    request,
    { ...request, id: 'r', reviewer_id: 'me', assignee_id: 'other' },
    { ...request, id: 'b', status: 'blocked', waiting_reason: 'Need signatures' },
    {
      ...request,
      id: 'p',
      status: 'waiting_provider',
      collaborator_ids: ['me'],
      assignee_id: null,
    },
    { ...request, id: 'unrelated', assignee_id: null },
  ];
  render(<TaskAlerts tasks={tasks} selfId="me" onOpen={vi.fn()} />);
  fireEvent.click(screen.getByText('Alerts (4)'));
  expect(screen.getByText(/Awaiting approval · Assigned to you/)).toBeTruthy();
  expect(screen.getByText(/Your approval needed/)).toBeTruthy();
  expect(screen.getByText(/Blocked · Assigned to you/)).toBeTruthy();
  expect(screen.getByText(/Waiting on provider · Collaborating/)).toBeTruthy();
  expect(screen.getByText('Need signatures')).toBeTruthy();
  fireEvent.click(screen.getByText('Mark all read'));
  expect(JSON.stringify(localStorage)).not.toContain('Need signatures');
});

it('resurfaces follow-ups and task deadlines independently after dismissal on an idle board', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T21:59:59Z'));
  const waiting: Task = {
    ...task,
    status: 'waiting_client',
    follow_up_date: '2026-12-15',
    due_date: '2026-12-17',
  };
  render(<TaskAlerts tasks={[waiting]} selfId="me" onOpen={vi.fn()} />);
  fireEvent.click(screen.getByText('Alerts (1)'));
  expect(screen.getByText(/Follow up 15 Dec · Task due 17 Dec · Waiting on client/)).toBeTruthy();
  function dismissAndAdvance(ms: number) {
    fireEvent.click(screen.getByText('Mark all read'));
    expect(screen.getByText('Alerts (0)')).toBeTruthy();
    act(() => vi.advanceTimersByTime(ms));
  }
  dismissAndAdvance(1000);
  expect(screen.getByText(/Follow-up due today · Task due 17 Dec/)).toBeTruthy();
  dismissAndAdvance(86400000);
  expect(screen.getByText(/Follow-up overdue · Task due 17 Dec/)).toBeTruthy();
  dismissAndAdvance(86400000);
  expect(screen.getByText(/Follow-up overdue · Task due today/)).toBeTruthy();
});
