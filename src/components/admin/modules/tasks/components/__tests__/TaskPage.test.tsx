/**
 * TaskPage — the task as a full page (create and edit share it).
 *
 * Task mutation hooks, api, communicationApi, and @hello-pangea/dnd are mocked
 * to prevent React Query context requirements and drag-drop DOM errors.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderWithQueryClient as render, screen, waitFor, within } from '@/test/utils';

const { mutationStub } = vi.hoisted(() => ({
  mutationStub: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

const { created, updated, apiPost, apiDelete, drag } = vi.hoisted(() => ({
  created: vi.fn(),
  updated: vi.fn(),
  apiPost: vi.fn(),
  apiDelete: vi.fn(),
  drag: { end: (_result: unknown) => {} },
}));
vi.mock('@/components/admin/modules/tasks/hooks', () => ({
  useCreateTask: () => ({ mutate: vi.fn(), mutateAsync: created, isPending: false }),
  useUpdateTask: () => ({ ...mutationStub(), mutateAsync: updated }),
  useDeleteTask: mutationStub,
  useDuplicateTask: mutationStub,
}));

vi.mock('@/components/admin/modules/communication/api', () => ({
  communicationApi: { getAllTemplates: vi.fn().mockResolvedValue([]), createTemplate: vi.fn() },
}));

const apiGet = vi.hoisted(() => vi.fn());
vi.mock('@/utils/api', () => ({
  api: { get: (url: string) => apiGet(url), post: apiPost, put: vi.fn(), delete: apiDelete },
}));

vi.mock('@/utils/api/client', () => ({
  api: { get: (url: string) => apiGet(url), post: apiPost, delete: apiDelete },
}));

vi.mock('@hello-pangea/dnd', () => ({
  DragDropContext: ({
    children,
    onDragEnd,
  }: {
    children: React.ReactNode;
    onDragEnd: typeof drag.end;
  }) => {
    drag.end = onDragEnd;
    return children;
  },
  Droppable: ({
    children,
  }: {
    children: (p: Record<string, unknown>, s: Record<string, unknown>) => React.ReactNode;
  }) =>
    children(
      { innerRef: () => {}, droppableProps: {}, placeholder: null },
      { isDraggingOver: false },
    ),
  Draggable: ({
    children,
  }: {
    children: (p: Record<string, unknown>, s: Record<string, unknown>) => React.ReactNode;
  }) =>
    children(
      { innerRef: () => {}, draggableProps: {}, dragHandleProps: {} },
      { isDragging: false },
    ),
}));

const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: (m: string) => toastError(m), info: vi.fn(), warning: vi.fn() },
}));

vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { firstName: 'Erin', lastName: 'Admin' } }),
}));

import { fireEvent } from '@/test/utils';
import { TaskPage } from '../TaskPage';
import type { Task } from '../../types';

const fixture: Task = {
  id: 't-1',
  title: 'Test Task',
  status: 'new',
  priority: 'medium',
  description: null,
  reminder_frequency: null,
  last_reminder_sent: null,
  is_template: false,
  due_date: null,
  assignee_initials: null,
  assignee_id: null,
  tags: [],
  category: null,
  created_by: 'test',
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
  completed_at: null,
  sort_order: 0,
};

const noop = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  apiGet.mockResolvedValue({ success: true, comments: [], checklist: [], attachments: [] });
  apiPost.mockReset();
  apiDelete.mockResolvedValue({ success: true });
});

describe('TaskPage', () => {
  it('shows a new task as a page, not a dialog', () => {
    render(<TaskPage onClose={noop} mode="create" />);
    expect(screen.getByRole('heading', { level: 1, name: 'New task' })).toBeTruthy();
    expect(screen.getByText('Goes into To do')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Save the task before posting an update.')).toBeTruthy();
    expect(screen.queryByLabelText('Task update')).toBeNull();
    expect(screen.getByRole('button', { name: 'Create task' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to board' })).toBeTruthy();
  });

  it('asks for a title inline before creating', async () => {
    render(<TaskPage onClose={noop} mode="create" />);
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));
    expect(await screen.findByText('Give the task a title')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Fix 1 field to create the task');
    expect(created).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Call the client' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));
    await waitFor(() => expect(created).toHaveBeenCalled());
    expect(created.mock.calls[0][0]).toMatchObject({ title: 'Call the client' });
    await waitFor(() => expect(noop).toHaveBeenCalled());
  });

  it('shows an existing task with its title, status and the next move', async () => {
    render(<TaskPage onClose={noop} mode="view" task={fixture} />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Test Task' })).toBeTruthy();
    });
    expect(screen.getByText('Task · To do · Not started')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More task actions' })).toBeTruthy();
  });

  it('hides the next move and the menu without edit and delete rights', () => {
    render(
      <TaskPage
        onClose={noop}
        mode="view"
        task={{ ...fixture, status: 'in_progress' }}
        canEdit={false}
        canDelete={false}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Send for review' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More task actions' })).toBeNull();
  });

  it('says when the attachments, checklist or activity cannot load', async () => {
    apiGet.mockRejectedValue(new Error('boom'));
    render(<TaskPage onClose={noop} mode="view" task={fixture} />);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't load the attachments"));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't load the checklist"));
    expect(await screen.findByText('Could not load task history.')).toBeTruthy();
    expect(updateInput().disabled).toBe(true);
    apiGet.mockResolvedValue({ comments: [] });
    click('Retry history');
    await waitFor(() => expect(updateInput().disabled).toBe(false));
  });

  it('shows skeleton rows while the sections load', () => {
    apiGet.mockReturnValue(new Promise(() => {}));
    render(<TaskPage onClose={noop} mode="view" task={fixture} />);
    expect(screen.getByRole('status', { name: 'Loading attachments' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Loading checklist' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Loading task history' })).toBeTruthy();
  });
});

const example = (id: string, canEdit = true) => (
  <TaskPage
    onClose={noop}
    mode="view"
    canEdit={canEdit}
    canDelete={false}
    task={{ ...fixture, id, title: 'Task ' + id }}
  />
);
const note = {
  id: 'n',
  taskId: 'a',
  text: 'A note',
  kind: 'update',
  authorName: 'Server author',
  createdAt: '2026-12-01',
};
const steps = [
  { id: '1', text: 'First', completed: false },
  { id: '2', text: 'Next', completed: true },
];
const updateInput = () => screen.getByLabelText('Task update') as HTMLTextAreaElement;
const stepInput = () => screen.getByPlaceholderText(/Add an item/) as HTMLInputElement;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const ready = () =>
  waitFor(() => {
    expect(screen.queryByRole('status', { name: 'Loading task history' })).toBeNull();
    expect(screen.queryByRole('status', { name: 'Loading checklist' })).toBeNull();
  });

describe('task detail changes', () => {
  it('posts only the text and creation stamp, then refreshes history without saving the task', async () => {
    apiPost.mockResolvedValue({ success: true, comment: note });
    const { queryClient } = render(example('a'));
    await ready();
    apiGet.mockResolvedValue({ comments: [note] });
    fireEvent.change(updateInput(), { target: { value: '  A note  ' } });
    click('Save update');
    await screen.findByText('A note');
    expect(updated).not.toHaveBeenCalled();
    expect(noop).not.toHaveBeenCalled();
    expect(apiPost).toHaveBeenCalledWith(
      '/task-comments/a',
      { comment: { text: 'A note' }, expectedCreatedAt: fixture.created_at },
      expect.objectContaining({ retryTransientFailures: false }),
    );
    expect(apiGet.mock.calls.filter(([path]) => path === '/task-comments/a')).toHaveLength(2);
    expect(screen.getByText('Server author')).toBeTruthy();
    expect(updateInput().value).toBe('');
    const queries = queryClient.getQueryCache().getAll();
    expect(queries.some((query) => query.queryKey.includes('comments'))).toBe(true);
    for (const query of queries) expect(query.meta?.persist).toBe(false);
  });

  it('shows task changes with unverified legacy authors and no edit or delete actions', async () => {
    apiGet.mockResolvedValue({
      comments: [
        { ...note, kind: 'approved', text: 'Approved by reviewer' },
        { id: 'p', userName: 'Earlier author', text: 'Earlier note', createdAt: '2026-02-02' },
        { ...note, id: 'q', kind: undefined, authorName: 'Old label', createdAt: '2026-01-02' },
      ],
      checklist: [],
    });
    render(example('a'));
    const history = await screen.findByRole('list', { name: 'Task history' });
    const rows = within(history).getAllByRole('listitem');
    expect(rows[0].textContent).toContain('Approved by reviewer');
    expect(rows[1].textContent).toContain('Earlier author');
    expect(rows[2].textContent).toContain('Old label');
    expect(within(history).getAllByText(/Author unverified/)).toHaveLength(2);
    expect(within(history).queryByRole('button')).toBeNull();
    expect(updated).not.toHaveBeenCalled();
    expect(noop).not.toHaveBeenCalled();
    click('Back to board');
    expect(noop).toHaveBeenCalledTimes(1);
  });

  it('never shows another task’s delayed response or carries the draft across', async () => {
    const slow = Promise.withResolvers<unknown>();
    apiGet.mockImplementation((url: string) =>
      url.endsWith('/a')
        ? slow.promise
        : Promise.resolve({
            success: true,
            comments: [{ ...note, taskId: 'b', text: 'Other note' }],
            checklist: [steps[1]],
          }),
    );
    const { rerender } = render(example('a'));
    rerender(example('b'));
    await screen.findByText('Other note');
    fireEvent.change(updateInput(), { target: { value: 'Unsent' } });
    await act(async () => {
      slow.resolve({ success: true, comments: [note], checklist: [steps[0]] });
      await slow.promise;
    });
    expect(screen.queryByText('A note')).toBeNull();
    expect(screen.queryByText('First')).toBeNull();
    expect(screen.getByText('Other note')).toBeTruthy();
    rerender(example('c'));
    await ready();
    expect(updateInput().value).toBe('');
  });

  it('keeps read-only task content visible while disabling edits', async () => {
    apiGet.mockResolvedValue({ success: true, comments: [note], checklist: steps });
    render(example('a', false));
    await screen.findByText('A note');
    expect(updateInput().disabled).toBe(true);
    expect(stepInput().disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'First' }));
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(apiPost).not.toHaveBeenCalled();
    expect(apiDelete).not.toHaveBeenCalled();
  });

  it('keeps an unsent draft after a failed post and lets the user retry once', async () => {
    apiPost
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ success: true, comment: note });
    render(example('a'));
    await ready();
    fireEvent.change(updateInput(), { target: { value: 'A note' } });
    click('Save update');
    await screen.findByText('Could not save the update. Please try again.');
    expect(updateInput().value).toBe('A note');
    click('Save update');
    await waitFor(() => expect(updateInput().value).toBe(''));
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(noop).not.toHaveBeenCalled();
  });

  it('rolls back failed edits and saves a drag in the displayed order', async () => {
    apiGet.mockResolvedValue({ success: true, comments: [], checklist: steps });
    apiPost
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (_url, body) => ({ success: true, ...body }));
    render(example('a'));
    await screen.findByText('First');
    fireEvent.click(screen.getByRole('checkbox', { name: 'First' }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Could not save the checklist. Please try again.'),
    );
    expect(screen.getByRole('checkbox', { name: 'First' }).getAttribute('aria-checked')).toBe(
      'false',
    );
    await act(async () => drag.end({ source: { index: 1 }, destination: { index: 0 } }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenLastCalledWith('/task-checklists/a', {
        checklist: [steps[1], steps[0]],
      }),
    );
    expect(screen.getAllByRole('checkbox')[0].getAttribute('aria-checked')).toBe('true');
    expect(noop).not.toHaveBeenCalled();
  });

  it('keeps a failed checklist load read-only until retry returns the saved list', async () => {
    apiGet.mockImplementation(async (path: string) => {
      if (path.includes('checklists')) throw Error('offline');
      return { success: true, comments: [] };
    });
    render(example('a'));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't load the checklist"));
    expect(stepInput().disabled).toBe(true);
    apiGet.mockResolvedValue({ success: true, checklist: steps });
    click('Retry checklist');
    await screen.findByText('First');
    expect(stepInput().disabled).toBe(false);
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('submits draft steps only with the new task even with create-only access', async () => {
    render(<TaskPage mode="create" canEdit={false} onClose={noop} />);
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Draft task' } });
    fireEvent.change(stepInput(), { target: { value: 'First' } });
    click('Add');
    await waitFor(() => expect(stepInput().value).toBe(''));
    click('Create task');
    await waitFor(() => expect(created).toHaveBeenCalledTimes(1));
    expect(apiPost).not.toHaveBeenCalled();
    expect(created.mock.calls[0][0]).toMatchObject({
      id: expect.any(String),
      checklist: [{ id: expect.any(String), text: 'First', completed: false }],
    });
    expect(apiGet.mock.calls).toEqual([['/tasks/people']]);
  });
});

describe('late task writes', () => {
  it('does not queue duplicate saves or put a late comment into the next task', async () => {
    const pending = Promise.withResolvers<unknown>();
    apiPost.mockReturnValueOnce(pending.promise);
    const { rerender } = render(example('a'));
    await ready();
    fireEvent.change(updateInput(), { target: { value: 'A note' } });
    click('Save update');
    click('Save update');
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
    rerender(example('b'));
    await ready();
    fireEvent.change(updateInput(), { target: { value: 'New draft' } });
    await act(async () => {
      pending.resolve({ success: true, comment: note });
      await pending.promise;
    });
    expect(screen.queryByText('A note')).toBeNull();
    expect(updateInput().value).toBe('New draft');
    expect(updated).not.toHaveBeenCalled();
  });

  it('does not submit the task when requesting attachment deletion', async () => {
    apiGet.mockResolvedValue({
      comments: [],
      checklist: [],
      attachments: [{ id: 'x', name: 'Sample', size: 22, uploadedAt: '2026-12-05' }],
    });
    render(example('a'));
    await screen.findByText('Sample');
    click('Delete');
    await screen.findByText('Delete attachment?');
    expect(updated).not.toHaveBeenCalled();
    expect(noop).not.toHaveBeenCalled();
  });
});

describe('task skills', () => {
  const endpoint = '/operating-manual/tasks/a';
  const skill = {
    id: 'guide',
    version: 3,
    title: 'Review',
    steps: ['Step one'],
    requirements: 'Check first',
    stopWhen: 'Unclear',
    completion: 'Filed',
  };
  const link = { id: 'link', skillId: skill.id, version: 3, skill };
  const view = { link: null, open: true, canManage: false };
  const details = { comments: [], checklist: [], attachments: [] };
  const checkbox = () =>
    screen.getByLabelText('Create checklist from these steps') as HTMLInputElement;

  it('links the selected version, refreshes the checklist and leaves the task form open', async () => {
    apiGet.mockImplementation((path: string) => {
      if (path.startsWith('/operating-manual/published')) return { items: [skill], more: false };
      if (path === endpoint) return apiPost.mock.calls.length ? { ...view, link } : view;
      return apiPost.mock.calls.length ? { ...details, checklist: steps } : details;
    });
    apiPost.mockResolvedValue({ ...view, link });
    render(example('a'));
    fireEvent.click(await screen.findByText('Choose skill'));
    expect(checkbox().checked).toBe(false);
    await waitFor(() => expect(checkbox().disabled).toBe(false));
    fireEvent.click(checkbox());
    fireEvent.click(await screen.findByText('Link skill'));
    expect(await screen.findByText('Step one')).toBeTruthy();
    expect(await screen.findByRole('checkbox', { name: 'First' })).toBeTruthy();
    for (const text of ['Check first', 'Unclear', 'Filed'])
      expect(screen.getByText(text)).toBeTruthy();
    expect(apiPost).toHaveBeenCalledWith(
      endpoint,
      {
        createdAt: fixture.created_at,
        expectedId: null,
        skillId: 'guide',
        version: 3,
        createChecklist: true,
      },
      expect.anything(),
    );
    expect(updated).not.toHaveBeenCalled();
    expect(noop).not.toHaveBeenCalled();
  });

  it('hides withdrawn instructions and confirms removal against the link that was opened', async () => {
    apiGet.mockImplementation((path: string) =>
      path === endpoint ? { ...view, link: { ...link, skill: null } } : details,
    );
    apiPost.mockRejectedValue(new Error('Changed elsewhere'));
    render(example('a'));
    await screen.findByText('This version is no longer published.');
    expect(screen.queryByText('Step one')).toBeNull();
    click('Remove link');
    expect(apiPost).not.toHaveBeenCalled();
    click('Remove');
    await screen.findByText('Changed elsewhere');
    expect(apiPost).toHaveBeenCalledWith(
      endpoint,
      {
        createdAt: fixture.created_at,
        expectedId: 'link',
        skillId: null,
        version: null,
        createChecklist: false,
      },
      expect.anything(),
    );
  });

  it('pages published skills without replacing an existing checklist', async () => {
    apiGet.mockImplementation((path: string) =>
      path.startsWith('/operating-manual/published')
        ? { items: [skill], more: true }
        : { ...details, ...view, checklist: steps },
    );
    render(example('a'));
    fireEvent.click(await screen.findByText('Choose skill'));
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await screen.findByText('Page 2');
    expect(apiGet).toHaveBeenCalledWith('/operating-manual/published?q=&offset=20');
    expect(checkbox().disabled).toBe(true);
  });

  const url = endpoint + '/runs';
  const brief = 'Draft internal review questions.';
  const run = {
    id: 'job-a',
    linkId: link.id,
    revision: 3,
    valid: true,
    agentName: 'Vasco',
    agentId: null,
    state: 'review',
    brief,
    autoComplete: false,
    events: [
      {
        at: '2026-01-01T12:00:00Z',
        actor: 'Vasco',
        action: 'submitted',
        note: 'Review the dates.',
      },
    ],
  };
  const choices = { agents: [{ id: 'external', name: 'Claude' }], vasco: true };
  function runs(current: typeof run | null, canManage = true, checklist: typeof steps = []) {
    apiGet.mockImplementation((path: string) => {
      if (path === url) return { ...choices, run: current };
      if (path === endpoint) return { ...view, link, canManage };
      return { ...details, checklist };
    });
    return render(example('a'));
  }
  const chooseAgent = async (value = 'vasco') => {
    fireEvent.change(await screen.findByLabelText('Assign to'), { target: { value } });
    fireEvent.change(screen.getByLabelText('Agent brief'), { target: { value: brief } });
  };
  it('requires explicit consent for automatic completion and a cleared checklist', async () => {
    apiPost.mockResolvedValue({ ...choices, run });
    const { queryClient } = runs(null);
    await chooseAgent();
    for (const field of ['Assign to', 'Agent brief'])
      expect(screen.getByLabelText(field).classList.contains('ds-input')).toBe(false);
    const auto = (await screen.findByLabelText(
      /Complete this task automatically/,
    )) as HTMLInputElement;
    expect(auto.checked).toBe(false);
    fireEvent.click(auto);
    click('Assign agent');
    expect(apiPost).not.toHaveBeenCalled();
    click('Assign');
    expect(await screen.findByText('Review the dates.')).toBeTruthy();
    expect(apiPost).toHaveBeenCalledWith(
      url,
      {
        action: 'start',
        agentId: null,
        updatedAt: fixture.updated_at,
        linkId: 'link',
        brief,
        autoComplete: true,
      },
      expect.anything(),
    );
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .every((q) => q.meta?.persist === false),
    ).toBe(true);
    expect(updated).not.toHaveBeenCalled();
  });
  it('requires review with open checklist items and delegates externally without automatic completion', async () => {
    runs(null, true, steps);
    await chooseAgent();
    await screen.findByText(/Vasco requires staff review/);
    expect(screen.queryByLabelText(/Complete this task automatically/)).toBeNull();
    await chooseAgent('external');
    expect(screen.getByText(/list_assigned_tasks/)).toBeTruthy();
    expect(screen.queryByLabelText(/Complete this task automatically/)).toBeNull();
    apiPost.mockRejectedValue(new Error('The task changed.'));
    click('Assign agent');
    click('Assign');
    await screen.findByText('The task changed.');
    expect(apiPost).toHaveBeenCalledWith(
      url,
      expect.objectContaining({ agentId: 'external', autoComplete: false }),
      expect.anything(),
    );
  });
  it('allows viewers to see progress without any run actions', async () => {
    runs(run, false);
    await screen.findByText('Review the dates.');
    expect(screen.queryByText('Cancel run')).toBeNull();
    expect(screen.queryByText('Approve and complete')).toBeNull();
  });
  it.each([true, false])(
    'uses the observed revision and only approves valid work (valid %s)',
    async (valid) => {
      const action = valid ? 'approve' : 'cancel';
      apiPost.mockResolvedValue({
        ...choices,
        run: { ...run, state: valid ? 'completed' : 'cancelled' },
      });
      runs({ ...run, valid });
      await screen.findByText('Review the dates.');
      if (!valid) {
        expect(screen.queryByText('Approve and complete')).toBeNull();
        expect(screen.getByText('This run is out of date.')).toBeTruthy();
      }
      click(valid ? 'Approve and complete' : 'Cancel run');
      expect(apiPost).not.toHaveBeenCalled();
      click(valid ? 'Complete task' : 'Cancel run');
      await waitFor(() =>
        expect(apiPost).toHaveBeenCalledWith(
          url,
          { action, runId: 'job-a', revision: 3 },
          expect.anything(),
        ),
      );
      if (!valid) await screen.findByText('Assign agent');
      expect(updated).not.toHaveBeenCalled();
    },
  );
  it('keeps a draft across completion without writing the old status back', async () => {
    const { rerender } = render(example('a'));
    await ready();
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: 'Edited locally' } });
    rerender(
      <TaskPage
        onClose={noop}
        mode="view"
        task={{ ...fixture, id: 'a', status: 'completed', updated_at: '2026-01-02' }}
      />,
    );
    expect(screen.getByText('Reopen')).toBeTruthy();
    click('Save changes');
    await waitFor(() => expect(updated).toHaveBeenCalledTimes(1));
    expect(updated.mock.calls[0][0]).toMatchObject({ description: 'Edited locally' });
    expect(updated.mock.calls[0][0]).not.toHaveProperty('status');
  });
});
