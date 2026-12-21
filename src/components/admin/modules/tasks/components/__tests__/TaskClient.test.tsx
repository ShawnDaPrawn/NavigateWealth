import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { fireEvent, renderWithQueryClient as render, screen, waitFor } from '@/test/utils';
import { APIError } from '@/utils/api/client';
import { tasksKeys } from '@/utils/queryKeys';
import { useBoardClients } from '../../hooks/useTaskClient';
import { ClientTasks } from '../ClientTasks';
import { TaskClient } from '../TaskClient';
import type { Task } from '../../types';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const access = vi.hoisted(() => ({ ready: true, tasks: true, clients: true, edit: true }));
vi.mock('@/utils/api/client', async (original) => ({ ...(await original<object>()), api }));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'staff' } }) }));
vi.mock('../../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({
    permissions: access.ready ? {} : undefined,
    canDo: (area: 'tasks' | 'clients', action: string) =>
      access[area] && (action === 'view' || access.edit),
  }),
}));

const task = { id: 't', status: 'waiting_provider', created_at: '2026-12-01' } as Task;
const client = { id: 'c', name: 'Alex Day', reference: 'NAV-AD-1234' };
const none = { client: null, unavailable: false, revision: null };
const linked = { ...none, client, revision: '8' };
const page = <TaskClient task={task} editable />;
function BoardNames({ tasks }: { tasks: Task[] }) {
  const clients = useBoardClients(tasks);
  return <p>{clients ? [...clients].map(([id, c]) => id + ': ' + c.name).join(', ') : 'none'}</p>;
}
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));

beforeEach(() => {
  vi.resetAllMocks();
  Object.assign(access, { ready: true, tasks: true, clients: true, edit: true });
  api.get.mockResolvedValue(linked);
});

describe('Task client links', () => {
  it.each(['ready', 'tasks', 'clients'] as const)(
    'does not query or show either side without %s',
    (key) => {
      access[key] = false;
      const { container } = render(
        <>
          {page}
          <ClientTasks clientId="c" />
        </>,
      );
      expect(container.textContent).toBe('');
      expect(api.get).not.toHaveBeenCalled();
    },
  );

  it('keeps view-only links navigable in both directions', async () => {
    access.edit = false;
    api.get
      .mockResolvedValueOnce(linked)
      .mockResolvedValueOnce({ tasks: [{ ...task, title: 'Review' }] });
    render(
      <MemoryRouter>
        {page}
        <ClientTasks clientId="c" />
      </MemoryRouter>,
    );
    expect((await screen.findByText(/Alex Day/)).getAttribute('href')).toBe(
      '?module=clients&client=c&ctab=notes',
    );
    expect((await screen.findByText('Review')).getAttribute('href')).toBe('/?module=tasks&task=t');
    expect(screen.queryByRole('button')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('searches privately, links explicitly and invalidates history', async () => {
    api.get.mockResolvedValueOnce(none);
    api.post.mockResolvedValueOnce({ clients: [client] }).mockResolvedValueOnce({ success: true });
    const { queryClient } = render(page);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await click('Link client');
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: ' Al ' } });
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
    await click('Link Alex Day · NAV-AD-1234');
    await screen.findByText(/Alex Day/);
    const options = expect.objectContaining({ retryTransientFailures: false, cache: 'no-store' });
    expect(api.post).toHaveBeenCalledWith('/tasks/client-options', { q: 'Al' }, options);
    expect(api.post).toHaveBeenCalledWith(
      '/tasks/t/client',
      { clientId: 'c', expectedRevision: null, expectedCreatedAt: task.created_at },
      options,
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: tasksKeys.comments('t') });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: tasksKeys.boardClients() });
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .every((q) => q.meta?.persist === false),
    ).toBe(true);
  });

  it('confirms unlink and refreshes an unavailable reference after conflict', async () => {
    api.get.mockResolvedValueOnce({ ...none, unavailable: true, revision: '7' });
    api.post.mockRejectedValue(new APIError('Internal', 409));
    render(page);
    await click('Unlink client');
    expect(api.post).not.toHaveBeenCalled();
    await click('Unlink');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('changed'));
    expect(screen.getByText(/Alex Day/)).toBeTruthy();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post.mock.calls[0][1]).toEqual({
      clientId: null,
      expectedRevision: '7',
      expectedCreatedAt: task.created_at,
    });
  });

  it('wraps a long unbroken surname in the replace-client confirmation', async () => {
    const name = 'Anna ' + 'S'.repeat(80);
    api.post.mockResolvedValueOnce({ clients: [{ id: 'd', name }] });
    render(page);
    await click('Change client');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Anna' } });
    await click('Link ' + name);
    expect(
      (await screen.findByText('Link this task to ' + name + ' instead?')).className,
    ).toContain('[overflow-wrap:anywhere]');
    await click('Cancel');
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it.each(['ready', 'tasks', 'clients'] as const)(
    'does not ask for the board clients without %s',
    (key) => {
      access[key] = false;
      render(<BoardNames tasks={[task]} />);
      expect(screen.getByText('none')).toBeTruthy();
      expect(api.get).not.toHaveBeenCalled();
    },
  );

  it('names board clients by task, and asks again when a task is added', async () => {
    api.get.mockResolvedValue({ links: [{ taskId: 't', client }], more: false });
    const { rerender } = render(<BoardNames tasks={[task]} />);
    await screen.findByText('t: Alex Day');
    const options = expect.objectContaining({ retryTransientFailures: false, cache: 'no-store' });
    expect(api.get).toHaveBeenCalledWith('/tasks/board-clients', options);
    rerender(<BoardNames tasks={[task]} />);
    expect(api.get).toHaveBeenCalledTimes(1);
    rerender(<BoardNames tasks={[task, { ...task, id: 'u', created_at: '2026-12-02' }]} />);
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(screen.getByText('t: Alex Day')).toBeTruthy();
  });

  it('picks up a link someone else changed within a minute, like the board', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      api.get
        .mockResolvedValueOnce({ links: [{ taskId: 't', client }], more: false })
        .mockResolvedValue({ links: [], more: false });
      render(<BoardNames tasks={[task]} />);
      await screen.findByText('t: Alex Day');
      await vi.advanceTimersByTimeAsync(60_000);
      await waitFor(() => expect(screen.queryByText('t: Alex Day')).toBeNull());
      expect(api.get).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
