import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeTestQueryClient } from '@/test/utils';
import type { Task } from '../types';

const baseTasks = [
  {
    id: 't-new',
    title: 'Send quote',
    assignee_id: 'a',
    assigned_by: 'a',
    status: 'new',
    priority: 'medium',
  },
  {
    id: 't-prog',
    title: 'Chase transfer',
    assignee_id: 'b',
    assigned_by: 'a',
    status: 'in_progress',
    priority: 'high',
  },
  {
    id: 't-done',
    title: 'File disclosure',
    assignee_initials: 'AX',
    status: 'completed',
    priority: 'low',
  },
  {
    id: 't-arch-1',
    assignee_id: 'a',
    title: 'Renew PI cover',
    status: 'archived',
    priority: 'medium',
    updated_at: '2026-09-30T00:00:00Z',
  },
  {
    id: 't-arch-2',
    title: 'Update FAIS log',
    status: 'archived',
    priority: 'low',
    updated_at: '2026-09-15T00:00:00Z',
  },
] as unknown as Task[];
let tasks = baseTasks;

const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({
  toast: { error: (m: string) => toastError(m), success: vi.fn(), info: vi.fn() },
}));

const perms = vi.hoisted(() => ({ create: true, superAdmin: false }));
const update = vi.hoisted(() => vi.fn());
const load = vi.hoisted(() => ({ error: null as Error | null, refetch: vi.fn() }));
vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    canDo: (_m: string, action: string) => (action === 'create' ? perms.create : true),
    isSuperAdmin: perms.superAdmin,
    permissions: { isSuperAdmin: perms.superAdmin, modules: {} },
  }),
}));

vi.mock('../hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks')>();
  const mutation = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    ...actual,
    useTasks: () => ({
      data: tasks,
      isLoading: false,
      error: load.error,
      refetch: load.refetch,
      isFetching: false,
    }),
    useTaskPeople: () => ({
      isSuccess: true,
      data: {
        selfId: 'a',
        people: [
          { id: 'a', name: 'Alex', initials: 'AX' },
          { id: 'b', name: 'Blair', initials: 'BL' },
        ],
      },
    }),
    useBoardClients: () => undefined,
    useUpdateTask: () => ({ mutate: update, isPending: false }),
    useDeleteTask: mutation,
    useMoveTask: mutation,
    useReorderTasks: mutation,
  };
});

vi.mock('@hello-pangea/dnd', () => ({
  DragDropContext: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../components/TaskAlerts', () => ({ TaskAlerts: () => null }));
vi.mock('../components/TaskColumn', () => ({
  TaskColumn: (props: {
    column: string;
    tasks: Task[];
    onViewTask: (t: Task) => void;
    onSendForReview: (t: Task) => void;
  }) => (
    <section aria-label={`column ${props.column}`}>
      {props.tasks.map((t) => (
        <div key={t.id}>
          <button onClick={() => props.onViewTask(t)}>{t.title}</button>
          <button onClick={() => props.onSendForReview(t)}>Send {t.title}</button>
        </div>
      ))}
    </section>
  ),
}));
vi.mock('../components/TaskPage', () => ({
  TaskPage: (props: {
    task?: Task | null;
    mode: string;
    onClose: () => void;
    backLabel: string;
  }) => (
    <div>
      <h1>{props.mode === 'create' ? 'New task' : props.task?.title}</h1>
      <button onClick={props.onClose}>Back to {props.backLabel}</button>
    </div>
  ),
}));

import { TaskManagementModule } from '../TaskManagementModule';

afterEach(() => {
  cleanup();
  tasks = baseTasks;
  vi.useRealTimers();
  toastError.mockClear();
  update.mockClear();
  perms.create = true;
  perms.superAdmin = false;
  load.error = null;
  load.refetch.mockClear();
});

function Location() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderAt(url = '/admin?module=tasks') {
  render(
    <QueryClientProvider client={makeTestQueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <TaskManagementModule />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('To-Do page', () => {
  it('shows the header, the four status cards and the three columns', () => {
    renderAt();
    expect(screen.getByRole('heading', { level: 1, name: 'To-Do' })).toBeDefined();
    for (const label of ['To do', 'In review', 'Overdue', 'Completed']) {
      expect(screen.getByRole('button', { name: new RegExp(`^${label}`) })).toBeDefined();
    }
    const todo = within(screen.getByRole('region', { name: 'column todo' }));
    expect(todo.getByText('Send quote')).toBeDefined();
    expect(todo.getByText('Chase transfer')).toBeDefined();
    expect(screen.getByRole('region', { name: 'column review' })).toBeDefined();
    expect(screen.getByRole('region', { name: 'column completed' })).toBeDefined();
    expect(screen.getByRole('button', { name: /^To do/ }).textContent).toContain('1 started');
  });

  it('filters the board from a stat card and keeps the filter in the address', () => {
    renderAt();
    const review = screen.getByRole('button', { name: /^In review/ });
    fireEvent.click(review);
    expect(review.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks&status=review');
    expect(screen.getByRole('region', { name: 'column review' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'column todo' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'column completed' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Status: In review' })).toBeDefined();

    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks');
  });

  it('counts overdue work and filters to it', () => {
    vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));
    tasks = [
      { ...baseTasks[0], due_date: '2026-12-10' },
      { ...baseTasks[1], due_date: '2026-12-13' },
      ...baseTasks.slice(2),
    ];
    renderAt();
    const overdue = screen.getByRole('button', { name: /^Overdue/ });
    expect(overdue.textContent).toContain('2');
    expect(overdue.textContent).toContain('Oldest is 4 days late');
    fireEvent.click(overdue);
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks&status=overdue');
    expect(screen.getByText('Send quote')).toBeDefined();
    expect(screen.queryByRole('region', { name: 'column completed' })).toBeNull();
  });

  it('sends a card for review from the board, with what was done', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Send Chase transfer' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Chase transfer')).toBeDefined();
    // Alex assigned it and is signed in, so Alex approves it.
    expect(dialog.getByText('Reviewer · You. You approve it yourself.')).toBeDefined();
    fireEvent.change(dialog.getByLabelText('What was done'), {
      target: { value: ' Transfer form sent ' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Send for review' }));
    expect(update).toHaveBeenCalledWith(
      {
        id: 't-prog',
        status: 'awaiting_approval',
        waiting_reason: 'Transfer form sent',
        expected_updated_at: undefined,
      },
      expect.anything(),
    );
  });

  it('scopes status totals, workload and ownership without losing the board size', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    expect(screen.queryByText('Chase transfer')).toBeNull();
    expect(screen.getByRole('button', { name: /^To do/ }).textContent).toContain('1');
    expect(screen.getByRole('tab', { name: /Board/ }).textContent).toContain('3');

    fireEvent.click(screen.getByRole('button', { name: 'Delegated by me' }));
    expect(screen.queryByText('Send quote')).toBeNull();
    expect(screen.getByText('Chase transfer')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Unassigned' }));
    expect(screen.getByText('File disclosure')).toBeDefined();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Workload by owner' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Alex 1 open/ }));
    expect(screen.getByTestId('search').textContent).toContain('scope=owner-a');
    expect(screen.getByText('Send quote')).toBeDefined();
    expect(screen.queryByText('Chase transfer')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^To do/ }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks');
  });

  it('keeps waiting cards in To do, review cards in Review, and filters the follow-ups due', async () => {
    vi.setSystemTime(new Date('2026-12-14T21:59:00Z'));
    tasks = [
      ...baseTasks,
      {
        ...baseTasks[0],
        id: 'client',
        title: 'Client documents',
        status: 'waiting_client',
        follow_up_date: '2026-12-15',
      },
      {
        ...baseTasks[0],
        id: 'provider',
        title: 'Provider reply',
        status: 'waiting_provider',
        follow_up_date: '2026-12-14',
      },
      {
        ...baseTasks[0],
        id: 'block',
        title: 'Find documents',
        status: 'blocked',
        waiting_reason: 'Missing record',
        follow_up_date: '2026-12-13',
      },
      {
        ...baseTasks[1],
        id: 'review',
        title: 'Draft advice',
        status: 'awaiting_approval',
        reviewer_id: 'a',
        follow_up_date: '2026-12-19',
      },
    ];
    renderAt('/admin?module=tasks&status=open&scope=mine');
    const todo = within(screen.getByRole('region', { name: 'column todo' }));
    for (const title of ['Send quote', 'Client documents', 'Provider reply', 'Find documents'])
      expect(todo.getByText(title)).toBeDefined();
    const review = within(screen.getByRole('region', { name: 'column review' }));
    expect(review.getByText('Draft advice')).toBeDefined();
    const inReview = screen.getByRole('button', { name: /^In review/ });
    expect(inReview.textContent).toContain('1 waiting for you');
    expect(screen.getByRole('button', { name: /^To do/ }).textContent).toContain('3 started');

    fireEvent.click(screen.getByRole('button', { name: 'Follow-ups due (2)' }));
    expect(screen.getByTestId('search').textContent).toContain('status=follow_up');
    expect(screen.queryByRole('region', { name: 'column completed' })).toBeNull();
    expect(screen.queryByText('Client documents')).toBeNull();
    expect(screen.queryByText('Send quote')).toBeNull();
    expect(screen.getByText('Provider reply')).toBeDefined();
    vi.setSystemTime(new Date('2026-12-14T22:01:00Z'));
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText('Client documents')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Search tasks'), {
      target: { value: 'missing record' },
    });
    expect(screen.queryByText('Client documents')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Find documents' }));
    await screen.findByRole('heading', { name: 'Find documents' });
  });

  it('filters by a waiting status and counts the work against its owner', async () => {
    tasks = [
      ...baseTasks,
      {
        ...baseTasks[0],
        id: 'wait',
        title: 'Get statement',
        status: 'waiting_provider',
        follow_up_date: '2026-12-15',
      },
    ];
    renderAt('/admin?module=tasks&status=waiting_provider');
    expect(screen.getByText('Get statement')).toBeDefined();
    expect(screen.queryByText('Send quote')).toBeNull();
    expect(screen.queryByText('No tasks match your filters.')).toBeNull();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Workload by owner' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Alex 2 open' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks');
    expect(screen.getByText('Send quote')).toBeDefined();
  });

  it('keeps a direct link outside the current view open and preserves the view on Back', async () => {
    renderAt('/admin?module=tasks&scope=mine&task=t-prog');
    await screen.findByRole('heading', { name: 'Chase transfer' });
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }));
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toBe('?module=tasks&scope=mine'),
    );
    expect(screen.queryByText('Chase transfer')).toBeNull();
  });

  it('opens a task as a page with the task in the address, and Back returns', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Chase transfer' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Chase transfer' }));
    expect(screen.queryByRole('heading', { name: 'To-Do' })).toBeNull();
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks&task=t-prog');

    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'To-Do' }));
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks');
  });

  it('opens the task named in the address (Dashboard "Due today" link)', async () => {
    renderAt('/admin?module=tasks&task=t-new');
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Send quote' }));
  });

  it('drops an unknown task from the address and says so', async () => {
    renderAt('/admin?module=tasks&task=nope');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Task not found'));
    expect(screen.getByRole('heading', { level: 1, name: 'To-Do' })).toBeDefined();
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks');
  });

  it('opens New task as a page at ?task=new', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'New task' }));
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks&task=new');
  });

  it('does not open a new task from the address without create rights', async () => {
    perms.create = false;
    renderAt('/admin?module=tasks&task=new');
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?module=tasks'));
    expect(screen.queryByRole('button', { name: 'New task' })).toBeNull();
  });

  it('lists archived tasks in their tab with search and a priority chip', async () => {
    renderAt('/admin?module=tasks&tab=archived');
    expect(screen.getByRole('tab', { name: /Archived/ }).getAttribute('data-state')).toBe('active');
    expect(screen.getByText('Renew PI cover')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Filter by priority' })).toBeDefined();

    fireEvent.change(screen.getByLabelText('Search archived tasks'), {
      target: { value: 'FAIS' },
    });
    expect(screen.queryByText('Renew PI cover')).toBeNull();
    expect(screen.getByText('1 of 2 archived')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Update FAIS log' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Update FAIS log' }));
    expect(screen.getByRole('button', { name: 'Back to archived tasks' })).toBeDefined();
  });

  it('counts the board and the archive in the tabs', () => {
    renderAt();
    expect(screen.getByRole('tab', { name: /Board/ }).textContent).toContain('3');
    expect(screen.getByRole('tab', { name: /Archived/ }).textContent).toContain('2');
  });

  it('shows the standard error with Try again when tasks cannot load', () => {
    load.error = new Error('boom');
    renderAt();
    expect(screen.getByRole('heading', { name: 'Unable to load tasks' })).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Board' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(load.refetch).toHaveBeenCalled();
  });

  it('keeps a linked task in the address while tasks fail to load', () => {
    load.error = new Error('boom');
    renderAt('/admin?module=tasks&task=t-new');
    expect(screen.getByRole('heading', { name: 'Unable to load tasks' })).toBeDefined();
    expect(toastError).not.toHaveBeenCalled();
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks&task=t-new');
  });

  it('says when no task matches the filters, with Clear filters', () => {
    renderAt();
    fireEvent.change(screen.getByLabelText('Search tasks'), { target: { value: 'zzz' } });
    expect(screen.getByText('No tasks match your filters.')).toBeDefined();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[1]);
    expect(screen.queryByText('No tasks match your filters.')).toBeNull();
  });

  it('says when no archived task matches, with Clear filters', () => {
    renderAt('/admin?module=tasks&tab=archived');
    fireEvent.change(screen.getByLabelText('Search archived tasks'), { target: { value: 'zzz' } });
    expect(
      screen.getByRole('heading', { name: 'No archived tasks match your filters' }),
    ).toBeDefined();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' }).at(-1)!);
    expect(screen.getByText('Renew PI cover')).toBeDefined();
  });
});

describe('To-Do without Renewals', () => {
  it('has no Renewals tab, and an old Renewals link opens the board', () => {
    renderAt('/admin?module=tasks&tab=renewals');
    expect(screen.queryByRole('tab', { name: 'Renewals' })).toBeNull();
    expect(screen.getByRole('tab', { name: /Board/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('region', { name: 'column todo' })).toBeDefined();
  });
});

describe('To-Do without Skills', () => {
  const ID = '1421b4e2-0bf4-4b9c-b1ae-74d0500d6e93';

  it('has only the Board and Archived tabs', () => {
    renderAt();
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.replace(/\d+/g, ''))).toEqual([
      'Board',
      'Archived',
    ]);
  });

  it('takes a super admin from an old Skills link to Agent Hub → Skills, with the procedure', async () => {
    perms.superAdmin = true;
    renderAt('/admin?module=tasks&tab=skills&skill=' + ID);
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toBe(
        '?module=password-manager&tab=skills&procedure=' + ID,
      ),
    );
  });

  it('opens the board for anyone else who follows an old Skills link', async () => {
    renderAt('/admin?module=tasks&tab=skills&skill=' + ID);
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?module=tasks'));
    expect(screen.getByRole('tab', { name: /Board/ }).getAttribute('aria-selected')).toBe('true');
  });
});
