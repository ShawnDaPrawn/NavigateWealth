import { StrictMode, type ReactNode } from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router';
import { act, fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { tasksKeys } from '@/utils/queryKeys';
import type { TaskComment } from '../types';
import type { BoardAgent, TaskAgentChoice, TaskAgentWork } from '../../../../../shared/task-agents';
import { TaskManagementModule } from '../TaskManagementModule';

const { api, permissions } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
  permissions: { edit: true },
}));
vi.mock('@/utils/api', () => ({ api }));
vi.mock('@/utils/api/client', async (original) => ({ ...(await original<object>()), api }));
vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => permissions.edit }),
}));
vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { firstName: 'Staff' } }),
}));
vi.mock('../../communication', () => ({ communicationApi: {} }));
vi.mock('@hello-pangea/dnd', () => {
  const item = ({ children }: { children: (provided: object, state: object) => ReactNode }) =>
    children({}, {});
  return {
    Draggable: item,
    Droppable: item,
    DragDropContext: ({ children }: { children: ReactNode }) => children,
  };
});

const initial = {
  id: 't',
  title: 'Prepare report',
  priority: 'medium',
  status: 'new',
  created_at: '2026-12-01',
  updated_at: '2026-12-05',
  tags: [],
  is_template: false,
};
const active = { ...initial, status: 'in_progress', updated_at: '2026-12-14' };
const endpoint = '/operating-manual/tasks/t';
const steps = [
  { id: '1', text: 'Confirm scope', completed: true },
  { id: '2', text: 'Review draft', completed: false },
  { id: '3', text: 'Check wording', completed: false },
];
let task: typeof initial & { last_update_at?: string; agent?: BoardAgent } = initial;
let comments: TaskComment[];
let details = { checklist: steps, attachments: [] };
let assigned = false;
let agents: TaskAgentChoice[];
let work: TaskAgentWork | null;
const claude: TaskAgentChoice = {
  id: 'claude',
  name: 'Claude',
  open: 0,
  tool: 'claude',
  runs: null,
  checkedAt: null,
};
beforeEach(() => {
  vi.resetAllMocks();
  permissions.edit = true;
  task = initial;
  comments = [];
  assigned = false;
  agents = [];
  work = null;
  details = { checklist: steps, attachments: [] };
  api.get.mockImplementation(async (path: string) => {
    if (path === '/tasks/people') return { selfId: 'staff', people: [] };
    if (path === '/task-comments/t') return { comments };
    if (path === '/tasks/all') return [task];
    if (path === '/tasks/stats') return { [task.status]: 1 };
    if (path === endpoint + '/agent') return { agents, work };
    if (path === endpoint)
      return {
        open: true,
        canManage: true,
        link: assigned
          ? { id: 'l', version: 1, skill: { title: 'Reports', steps: ['Make a draft'] } }
          : null,
      };
    if (path === endpoint + '/runs')
      return {
        vasco: true,
        run: {
          id: 'job',
          state: 'working',
          linkId: 'l',
          agentName: 'Vasco',
          brief: 'Prepare an internal summary',
          valid: true,
          events: [],
        },
      };
    return details;
  });
  api.post.mockImplementation(
    async (path: string, body: typeof details & { comment: { text: string } }) => {
      if (path === endpoint + '/start') {
        if (!assigned) task = active;
        return task;
      }
      if (path === '/task-checklists/t') return { success: true, checklist: body.checklist };
      if (path === '/task-comments/t') {
        const comment: TaskComment = {
          id: 'c',
          taskId: 't',
          kind: 'update',
          authorName: 'Staff',
          text: body.comment.text,
          createdAt: initial.updated_at,
        };
        comments = [comment, ...comments];
        return { comment };
      }
      throw new Error('Unexpected request');
    },
  );
});
function renderPage(deep = false) {
  return renderWithQueryClient(
    <StrictMode>
      <MemoryRouter initialEntries={[deep ? '/admin?module=tasks&task=t' : '/admin?module=tasks']}>
        <TaskManagementModule />
      </MemoryRouter>
    </StrictMode>,
  );
}
async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
describe('Start and resume work', () => {
  it('opens the working task, advances the first unfinished step and resumes without another start', async () => {
    renderPage();
    await click('Start');
    await screen.findByText('Task · To do · Started');
    expect(api.post).toHaveBeenCalledWith(
      endpoint + '/start',
      { createdAt: initial.created_at, updatedAt: initial.updated_at },
      expect.objectContaining({ retryTransientFailures: false }),
    );
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('1 of 3 complete')).toBeTruthy();
    const next = await screen.findByRole('checkbox', { name: 'Next step: Review draft' });
    expect(
      next.compareDocumentPosition(screen.getByLabelText(/Title/)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(next);
    await screen.findByRole('checkbox', { name: 'Next step: Check wording' });
    expect(api.post).toHaveBeenCalledWith('/task-checklists/t', {
      checklist: [steps[0], { ...steps[1], completed: true }, steps[2]],
      base: steps,
    });
    await click('Back to board');
    // A started card opens where the work left off; its own button sends it for review.
    expect(await screen.findByRole('button', { name: 'Send for review' })).toBeTruthy();
    fireEvent.click(screen.getByText('Prepare report'));
    await screen.findByText('Next step');
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.patch).not.toHaveBeenCalled();
  });
  it.each([
    ['folds the list away while a person works the card', undefined, false],
    [
      'shows the whole list, and who ticked each step, while an agent has the card',
      { name: 'Claude', state: 'working', since: initial.created_at } as const,
      true,
    ],
  ])('%s', async (_name, agent, open) => {
    task = { ...initial, status: 'in_progress', agent };
    renderPage(true);
    const list = (await screen.findByText('Manage checklist')).closest('details');
    expect(list?.open).toBe(open);
  });
  it('keeps the form and activity drafts, waits for retry and offers an empty checklist and skill', async () => {
    details.checklist = [];
    api.post.mockRejectedValueOnce(new Error('Please refresh.'));
    renderPage(true);
    const title = await screen.findByLabelText(/Title/);
    fireEvent.change(title, { target: { value: 'New local title' } });
    fireEvent.change(screen.getByLabelText('Task update'), {
      target: { value: 'Checked the dates' },
    });
    expect(api.post).not.toHaveBeenCalled();
    await click('Start');
    await screen.findByText('Could not start task.');
    expect(screen.getByText('Task · To do · Not started')).toBeTruthy();
    expect(api.post).toHaveBeenCalledTimes(1);
    await click('Retry start');
    await screen.findByText('Task · To do · Started');
    expect(await screen.findByText('Add your first step')).toBeTruthy();
    expect(screen.getByText('Choose skill')).toBeTruthy();
    expect(screen.getByDisplayValue('New local title')).toBeTruthy();
    await click('Log update');
    expect(document.activeElement).toBe(screen.getByDisplayValue('Checked the dates'));
    await click('Save update');
    await waitFor(() => expect(screen.queryByDisplayValue('Checked the dates')).toBeNull());
    expect(screen.getByText('Checked the dates')).toBeTruthy();
    expect(api.post).toHaveBeenCalledWith(
      '/task-comments/t',
      { comment: { text: 'Checked the dates' }, expectedCreatedAt: initial.created_at },
      expect.objectContaining({ retryTransientFailures: false }),
    );
    expect(api.patch).not.toHaveBeenCalled();
  });
  it('refreshes history when the board polls and drops the draft if the task ID is reused', async () => {
    const { queryClient } = renderPage(true);
    const refresh = () => act(() => queryClient.invalidateQueries({ queryKey: tasksKeys.lists() }));
    await screen.findByText('No updates yet.');
    fireEvent.change(screen.getByLabelText('Task update'), { target: { value: 'Local draft' } });
    const createdAt = '2026-12-16';
    task = { ...task, last_update_at: createdAt };
    comments = [
      {
        id: 'n',
        taskId: task.id,
        createdAt,
        kind: 'update',
        text: 'New update',
        authorName: 'Colleague',
      },
    ];
    await refresh();
    await screen.findByText('New update');
    expect(screen.getByDisplayValue('Local draft')).toBeTruthy();
    task = { ...task, created_at: '2026-12-17' };
    comments = [];
    await refresh();
    await screen.findByText('No updates yet.');
    expect(screen.queryByText('New update')).toBeNull();
    expect(screen.queryByDisplayValue('Local draft')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });
  it('accepts typing during a history refresh but waits to post the update', async () => {
    const { queryClient } = renderPage(true);
    await screen.findByText('No updates yet.');
    const pending = Promise.withResolvers<unknown>();
    api.get.mockReturnValueOnce(pending.promise);
    const refreshing = queryClient.invalidateQueries({ queryKey: tasksKeys.comments('t') });
    const field = screen.getByLabelText('Task update');
    fireEvent.change(field, { target: { value: 'Still typing' } });
    const button = screen.getByRole('button', { name: 'Save update' }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(true));
    expect(field.matches(':disabled')).toBe(false);
    fireEvent.click(button);
    expect(api.post).not.toHaveBeenCalled();
    await act(async () => {
      pending.resolve({ comments });
      await refreshing;
    });
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(screen.getByDisplayValue('Still typing')).toBeTruthy();
  });

  it('does not retry a pending start on a remount or overwrite another page', async () => {
    const pending = Promise.withResolvers<unknown>();
    api.post.mockReturnValueOnce(pending.promise);
    renderPage();
    await click('Start');
    await screen.findByText('Starting task');
    await click('Back to board');
    await click('Start');
    await screen.findByText('Starting task');
    expect(
      (screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await act(async () => {
      task = active;
      pending.resolve(active);
      await pending.promise;
    });
    await screen.findByText('Task · To do · Started');
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.patch).not.toHaveBeenCalled();
  });
  it('keeps the conflict and draft when another edit changes the task timestamp', async () => {
    api.post.mockImplementationOnce(async () => {
      task = { ...task, title: 'Updated by colleague', updated_at: '2026-12-12' };
      throw new Error('The task changed.');
    });
    renderPage(true);
    fireEvent.change(await screen.findByLabelText(/Title/), { target: { value: 'My draft' } });
    await click('Start');
    await screen.findByRole('heading', { name: 'Updated by colleague' });
    expect(screen.getByText('Could not start task.')).toBeTruthy();
    expect(screen.getByDisplayValue('My draft')).toBeTruthy();
    await click('Retry start');
    await screen.findByText('Task · To do · Started');
    expect(api.post).toHaveBeenLastCalledWith(
      endpoint + '/start',
      { createdAt: initial.created_at, updatedAt: '2026-12-12' },
      expect.anything(),
    );
  });
  it.each(['new', 'in_progress', 'completed', 'archived'])(
    'keeps an unchanged %s task untouched when opened by URL',
    async (status) => {
      task = { ...initial, status };
      assigned = status === 'new';
      renderPage(true);
      const title = (await screen.findByLabelText(/Title/)) as HTMLInputElement;
      if (assigned) await screen.findByText('Draft by Vasco');
      const save = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
      expect(save.disabled).toBe(true);
      fireEvent.submit(title.form!);
      fireEvent.change(title, { target: { value: 'Edited title' } });
      expect(save.disabled).toBe(false);
      fireEvent.change(title, { target: { value: initial.title } });
      expect(save.disabled).toBe(true);
      expect(api.patch).not.toHaveBeenCalled();
      expect(api.post).not.toHaveBeenCalled();
    },
  );
  it('gives an agent only what is saved on the card', async () => {
    agents = [claude];
    renderPage(true);
    await click('Give to an agent');
    fireEvent.change(screen.getByLabelText('Instructions for Claude'), {
      target: { value: 'Download the statement.' },
    });
    const give = screen.getByRole('button', { name: 'Give to Claude' }) as HTMLButtonElement;
    expect(give.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Not saved yet' } });
    expect(screen.getByText(/Save your changes first/)).toBeTruthy();
    expect(give.disabled).toBe(true);
  });
  it('says how each agent runs before it is given the card', async () => {
    agents = [
      { ...claude, runs: 'Every hour on weekdays', checkedAt: '2026-12-23T10:05:00' },
      { ...claude, id: 'gpt', name: 'ChatGPT', tool: 'chatgpt' },
    ];
    renderPage(true);
    await click('Give to an agent');
    expect(
      screen.getByText(
        'Claude runs on a schedule: Every hour on weekdays. It last checked its tasks on 23 Dec, 10:05.',
      ),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Agent'), { target: { value: 'gpt' } });
    expect(
      screen.getByText(
        'ChatGPT has no schedule, so it will not start by itself. Ask it in ChatGPT to check its tasks. No task check recorded yet.',
      ),
    ).toBeTruthy();
  });
  it('says that a card waits for an agent with no schedule, until the agent reads it', async () => {
    agents = [claude];
    work = {
      id: 'w',
      agentId: 'claude',
      agentName: 'Claude',
      instructions: 'Download it.',
      givenBy: 'staff',
      givenAt: '2026-12-23T10:00:00',
      openedAt: null,
      sentBackAt: null,
      question: null,
      askedAt: null,
      answeredAt: null,
      changedAt: '2026-12-23T10:00:00',
      state: 'given',
      connected: true,
    };
    const { unmount } = renderPage(true);
    await screen.findByText('Given on 23 Dec, 10:00. Claude starts when it next checks its tasks.');
    expect(screen.getByText(/Ask it in Claude to check its tasks/)).toBeTruthy();
    unmount();
    work = { ...work, openedAt: '2026-12-23T10:05:00' };
    renderPage(true);
    await screen.findByText(/Read the card on 23 Dec, 10:05/);
    expect(screen.queryByText(/Ask it in Claude/)).toBeNull();
  });
  it('directs the user to an existing draft without changing the task or creating another run', async () => {
    assigned = true;
    renderPage();
    await click('Start');
    await screen.findByText('Vasco is already drafting this.');
    expect(screen.getByText('Task · To do · Not started')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    const save = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    const title = screen.getByLabelText(/Title/) as HTMLInputElement;
    expect(save.disabled).toBe(true);
    fireEvent.submit(title.form!);
    fireEvent.change(title, { target: { value: 'A different title' } });
    expect(save.disabled).toBe(false);
    fireEvent.change(title, { target: { value: initial.title } });
    expect(save.disabled).toBe(true);
    const heading = await screen.findByText('Draft by Vasco');
    await click('See the draft');
    expect(document.activeElement).toBe(heading);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.patch).not.toHaveBeenCalled();
  });
  it.each(['view', 'template'])('hides Start from the board and page for %s', async (mode) => {
    permissions.edit = mode !== 'view';
    task = { ...initial, is_template: mode === 'template' };
    renderPage();
    const card = await screen.findByText(initial.title);
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    fireEvent.click(card);
    await screen.findByText('Task · To do · Not started');
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });
});
