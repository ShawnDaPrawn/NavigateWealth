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

const perms = vi.hoisted(() => ({ create: true }));
const load = vi.hoisted(() => ({ error: null as Error | null, refetch: vi.fn() }));
vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    canDo: (_m: string, action: string) => (action === 'create' ? perms.create : true),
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
      data: {
        selfId: 'a',
        people: [
          { id: 'a', name: 'Alex', initials: 'AX' },
          { id: 'b', name: 'Blair', initials: 'BL' },
        ],
      },
    }),
    useUpdateTask: mutation,
    useDeleteTask: mutation,
    useMoveTask: mutation,
    useReorderTasks: mutation,
  };
});

vi.mock('@hello-pangea/dnd', () => ({
  DragDropContext: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../components/TaskAlerts', () => ({ TaskAlerts: () => null }));
vi.mock('../components/RenewalAlertScanner', () => ({
  RenewalAlertScanner: () => <p>renewal scanner</p>,
}));
vi.mock('../components/TaskColumn', () => ({
  TaskColumn: (props: { status: string; tasks: Task[]; onViewTask: (t: Task) => void }) => (
    <section aria-label={`column ${props.status}`}>
      {props.tasks.map((t) => (
        <button key={t.id} onClick={() => props.onViewTask(t)}>
          {t.title}
        </button>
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
  perms.create = true;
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
  it('shows the header, the four status cards and the board', () => {
    renderAt();
    expect(screen.getByRole('heading', { level: 1, name: 'To-Do' })).toBeDefined();
    for (const label of ['Open', 'To do', 'In progress', 'Completed']) {
      expect(screen.getByRole('button', { name: new RegExp(`^${label}`) })).toBeDefined();
    }
    expect(screen.getByRole('region', { name: 'column new' })).toBeDefined();
    expect(screen.getByRole('region', { name: 'column completed' })).toBeDefined();
  });

  it('filters the board from a stat card and keeps the filter in the address', () => {
    renderAt();
    const open = screen.getByRole('button', { name: /^Open/ });
    fireEvent.click(open);
    expect(open.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks&status=open');
    expect(screen.getByRole('region', { name: 'column in_progress' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'column completed' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Status: Open' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks');
  });

  it('scopes status totals, workload and ownership without losing the board size', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    expect(screen.queryByText('Chase transfer')).toBeNull();
    expect(screen.getByRole('button', { name: /^Open/ }).textContent).toContain('1');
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
    fireEvent.click(screen.getByRole('button', { name: /^Open/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks');
  });

  it('surfaces follow-ups in date order, including overnight changes, and opens from the due filter', async () => {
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
    const panel = within(screen.getByRole('region', { name: 'Waiting and review' }));
    const rows = panel.getAllByRole('button');
    expect(rows[0].textContent).toContain('Overdue · 13 Dec 2026');
    expect(rows[1].textContent).toContain('Today · 14 Dec 2026');
    expect(rows[2].textContent).toContain('Client documents');
    expect(rows[3].textContent).toContain('Review by Alex');
    expect(screen.getByRole('button', { name: /^Open/ }).textContent).toContain('5');
    fireEvent.click(screen.getByRole('button', { name: 'Follow-ups due (2)' }));
    expect(screen.getByTestId('search').textContent).toContain('status=follow_up');
    expect(screen.queryByRole('region', { name: 'column new' })).toBeNull();
    expect(screen.queryByText('Client documents')).toBeNull();
    vi.setSystemTime(new Date('2026-12-14T22:01:00Z'));
    fireEvent(document, new Event('visibilitychange'));
    expect(panel.getByText('Client documents')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Search tasks'), {
      target: { value: 'missing record' },
    });
    expect(panel.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(panel.getByRole('button'));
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

describe('To-Do › Renewals', () => {
  it('opens the renewal scan from its tab, without the New task button', () => {
    renderAt();
    const renewals = screen.getByRole('tab', { name: 'Renewals' });
    fireEvent.mouseDown(renewals);
    fireEvent.click(renewals);
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks&tab=renewals');
    expect(screen.getByText('renewal scanner')).toBeDefined();
    expect(screen.queryByRole('button', { name: /New task/ })).toBeNull();
  });

  it('is not offered to staff who cannot make tasks', () => {
    perms.create = false;
    renderAt('/admin?module=tasks&tab=renewals');
    expect(screen.queryByRole('tab', { name: 'Renewals' })).toBeNull();
    expect(screen.queryByText('renewal scanner')).toBeNull();
    expect(screen.getByRole('region', { name: 'column new' })).toBeDefined();
  });
});
