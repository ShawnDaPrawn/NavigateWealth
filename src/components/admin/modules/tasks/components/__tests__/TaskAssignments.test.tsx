import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient as render, screen, waitFor, within } from '@/test/utils';
import { VASCO_AGENT_ID } from '../../../../../../shared/task-agents';
import type { Task } from '../../types';
import { TaskPage } from '../TaskPage';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('@/utils/api', () => ({ api }));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: {} }) }));
const copyToClipboard = vi.hoisted(() => vi.fn());
vi.mock('@/utils/clipboard', () => ({ copyToClipboard }));
vi.mock('../../../communication', () => ({ communicationApi: {} }));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: false }),
}));

const people = ['Ava', 'Ben', 'Kim', 'Luz'].map((name) => ({
  id: name.toLowerCase(),
  name,
  initials: name[0],
}));
const task = {
  id: 'task',
  title: 'Prepare proposal',
  status: 'new',
  priority: 'medium',
  updated_at: '2026-01-02',
  assignee_id: null,
  assignee_initials: 'AV',
} as Task;
const page = (current = task, canEdit = true) => (
  <TaskPage mode="edit" task={current} canEdit={canEdit} onClose={vi.fn()} />
);
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const save = async () => {
  click('Save changes');
  await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
  return api.patch.mock.calls[0][1];
};
beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockImplementation(async (path) =>
    path === '/tasks/people'
      ? { selfId: 'ava', people }
      : { checklist: [], comments: [], attachments: [] },
  );
  api.patch.mockResolvedValue(task);
  api.post.mockResolvedValue(task);
});

describe('Task assignments', () => {
  it('starts a new task with its creator as owner, and creates it unassigned on request', async () => {
    render(<TaskPage mode="create" canEdit={false} onClose={vi.fn()} />);
    await waitFor(() =>
      expect((screen.getByLabelText('Owner') as HTMLSelectElement).value).toBe('ava'),
    );
    expect(screen.queryByText('Assign to me')).toBeNull();
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: task.title } });
    choose('Owner', '');
    click('Create task');
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    // Sent even when nobody is chosen: the server gives an unnamed owner to the creator.
    expect(api.post.mock.calls[0][1]).toMatchObject({ assignee_id: null });
  });
  it('leaves the owner to the server while the people list is unavailable', async () => {
    api.get.mockImplementation(async (path) => {
      if (path === '/tasks/people') throw new Error('Personnel unavailable');
      return { checklist: [], comments: [], attachments: [] };
    });
    render(<TaskPage mode="create" canEdit={false} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: task.title } });
    click('Create task');
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('assignee_id');
  });
  it('sets one owner, separate reviewers and multiple collaborators when creating', async () => {
    render(<TaskPage mode="create" canEdit={false} onClose={vi.fn()} />);
    await waitFor(() =>
      expect((screen.getByLabelText('Owner') as HTMLSelectElement).value).toBe('ava'),
    );
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: task.title } });
    choose('Reviewer', 'ben');
    choose('Add collaborator', 'kim');
    choose('Add collaborator', 'luz');
    const options = Array.from(
      (screen.getByLabelText('Add collaborator') as HTMLSelectElement).options,
    );
    expect(options.slice(1).every((option) => option.disabled)).toBe(true);
    click('Create task');
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post.mock.calls[0][1]).toMatchObject({
      assignee_id: 'ava',
      reviewer_id: 'ben',
      collaborator_ids: ['kim', 'luz'],
    });
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('assignee_initials');
  });
  it('names who made the task and where it came from', async () => {
    render(
      page({ ...task, created_by: 'kim', created_at: '2026-12-18', source: { kind: 'note' } }),
    );
    expect(await screen.findByText('Created by Kim from a note on 18 Dec 2026')).toBeTruthy();
  });
  it('preserves initials when changing other roles and keeps unavailable collaborators', async () => {
    render(page({ ...task, collaborator_ids: ['former'] }));
    await screen.findByText('Assign to me');
    expect(screen.getByText('AV · Initials only')).toBeTruthy();
    choose('Reviewer', 'kim');
    choose('Add collaborator', 'luz');
    expect(await save()).toEqual({
      reviewer_id: 'kim',
      collaborator_ids: ['former', 'luz'],
      expected_updated_at: task.updated_at,
    });
  });
  it('distinguishes clearing old initials from leaving them alone', async () => {
    render(page());
    await screen.findByText('Assign to me');
    choose('Owner', '');
    expect(await save()).toEqual({ assignee_id: null, expected_updated_at: task.updated_at });
  });
  it('shows reassignment history and keeps a read-only unavailable owner visible', async () => {
    render(
      page(
        {
          ...task,
          assignee_id: 'former',
          assignment_history: [
            {
              at: '2026-02-05T13:00:00Z',
              by: 'kim',
              by_name: 'Kim',
              from: 'ava',
              to: 'former',
              collaborator_ids: ['luz'],
              reviewer_id: 'ben',
            },
          ],
        },
        false,
      ),
    );
    await screen.findByText('Owner · Ava → Unavailable · former');
    expect(screen.getByText('AV · Unavailable · former')).toBeTruthy();
    expect(screen.getByLabelText('Owner').matches(':disabled')).toBe(true);
    expect(screen.getByText('Reviewer · Ben')).toBeTruthy();
    expect(screen.getByText('Collaborators · Luz')).toBeTruthy();
    expect(screen.queryByText('Assign to me')).toBeNull();
  });
  it('blocks stale role changes and keeps independent edits through conflict recovery', async () => {
    const { rerender } = render(page());
    await screen.findByText('Assign to me');
    choose('Owner', 'kim');
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: 'New draft' } });
    rerender(page({ ...task, assignee_id: 'ben', updated_at: '2026-01-04' }));
    expect(screen.getByRole('button', { name: 'Save changes' }).matches(':disabled')).toBe(true);
    click('Use saved assignments');
    expect(await save()).toEqual({ description: 'New draft' });
  });
});

describe('Task follow-ups', () => {
  const stamp = { expected_updated_at: task.updated_at };
  const date = '2099-01-04';
  const waiting = {
    ...task,
    status: 'awaiting_approval',
    reviewer_id: 'ben',
    follow_up_date: date,
  } as Task;
  const locked = (name: string) => screen.getByRole('button', { name }).matches(':disabled');
  it('requires a date and blocker, preserves the title draft and sends only follow-up fields', async () => {
    render(page());
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Unsaved title' } });
    click('Set follow-up');
    choose('Waiting for', 'blocked');
    choose('Reason', 'Waiting on documentation');
    choose('Follow-up date', '2000-01-01');
    expect(locked('Save follow-up')).toBe(true);
    choose('Follow-up date', date);
    choose('Reason', ' ');
    expect(locked('Save follow-up')).toBe(true);
    choose('Reason', ' Missing details ');
    click('Save follow-up');
    await screen.findByText('Set follow-up');
    expect(api.patch).toHaveBeenCalledWith('/tasks/task', {
      ...stamp,
      status: 'blocked',
      follow_up_date: date,
      waiting_reason: 'Missing details',
    });
    expect(screen.getByDisplayValue('Unsaved title')).toBeTruthy();
  });
  it('sends a task for review with what was done, to whoever assigned it', async () => {
    render(page({ ...task, status: 'in_progress', assigned_by: 'ben' }));
    await screen.findByText('Set follow-up');
    click('Set follow-up');
    const choices = Array.from((screen.getByLabelText('Waiting for') as HTMLSelectElement).options);
    expect(choices.map((option) => option.value)).not.toContain('awaiting_approval');
    click('Discard follow-up');
    choose('Description', 'Unsaved change');
    expect(locked('Send for review')).toBe(true);
    choose('Description', '');
    // A task reaches Completed only by approval on its review card.
    expect(screen.queryByRole('button', { name: 'Complete' })).toBeNull();
    click('Send for review');
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText('Reviewer · Ben')).toBeTruthy();
    fireEvent.change(dialog.getByLabelText('What was done'), {
      target: { value: ' Proposal drafted ' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Send for review' }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/tasks/task', {
        ...stamp,
        status: 'awaiting_approval',
        waiting_reason: 'Proposal drafted',
      }),
    );
  });
  it('sends self-assigned work to its sender for approval', async () => {
    render(page({ ...task, status: 'in_progress', assigned_by: 'ava' }));
    await screen.findByText('Set follow-up');
    click('Send for review');
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText('Reviewer · You. You approve it yourself.')).toBeTruthy();
  });
  it('never approves local drafts or an unseen update to the task', async () => {
    const review = { ...waiting, reviewer_id: 'ava' };
    const { rerender } = render(page(review));
    const approve = await screen.findByRole('button', { name: 'Approve and complete' });
    choose('Description', 'Unsaved edit');
    fireEvent.click(approve);
    expect(approve.matches(':disabled')).toBe(true);
    choose('Description', '');
    rerender(page({ ...review, description: 'Remote edit', updated_at: '2026-02-10' }));
    fireEvent.click(approve);
    expect(approve.matches(':disabled')).toBe(true);
    expect(screen.getByText(/Reopen the task to review/)).toBeTruthy();
    expect(api.patch).not.toHaveBeenCalled();
  });
  it.each([
    ['ben', 'Take it back', 'in_progress', 'Waiting for Ben'],
    ['ava', 'Approve and complete', 'completed', 'Waiting for you'],
  ])('reserves approval for the reviewer %s', async (reviewer_id, action, status, pill) => {
    render(page({ ...waiting, reviewer_id, waiting_reason: 'Proposal drafted' }));
    await screen.findByText(pill);
    expect(screen.getByRole('heading', { name: 'In review' })).toBeTruthy();
    expect(screen.getByText('Proposal drafted')).toBeTruthy();
    expect(screen.getByLabelText('Reviewer').matches(':disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Send for review' })).toBeNull();
    if (reviewer_id !== 'ava') expect(screen.queryByText('Approve and complete')).toBeNull();
    click(action);
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/tasks/task', { ...stamp, status }),
    );
  });
  it('shows the last draft by Vasco where the reviewer decides, ready to copy', async () => {
    const entry = { taskId: 'task', kind: 'update', createdAt: '2026-02-03T08:00:00Z' };
    const comments = [
      { ...entry, id: '3', authorId: 'ben', text: 'Checked the date' },
      { ...entry, id: '2', authorId: VASCO_AGENT_ID, text: 'Dear client, second draft' },
      { ...entry, id: '1', authorId: VASCO_AGENT_ID, text: 'Dear client, first draft' },
    ];
    api.get.mockImplementation(async (path) =>
      path === '/tasks/people'
        ? { selfId: 'ava', people }
        : { checklist: [], comments, attachments: [] },
    );
    copyToClipboard.mockResolvedValue(undefined);
    const review = { ...waiting, reviewer_id: 'ava' };
    const agent = { name: 'Vasco', state: 'review' as const, since: '2026-02-03T08:00:00Z' };
    const { rerender } = render(page({ ...review, agent }));
    const panel = within(await screen.findByRole('region', { name: 'In review' }));
    expect(await panel.findByText('Dear client, second draft')).toBeTruthy();
    expect(panel.queryByText('Dear client, first draft')).toBeNull();
    click('Copy draft');
    expect(copyToClipboard).toHaveBeenCalledWith('Dear client, second draft');
    // Someone else did the work since: the old draft is only history.
    rerender(page(review));
    await waitFor(() => expect(panel.queryByText('Draft by Vasco')).toBeNull());
  });
  const current = {
    ...waiting,
    reviewer_id: 'ava',
    created_at: '2026-01-01',
    updated_at: '2026-02-03T08:00:00.123456+00:00',
    agent: { name: 'Vasco', state: 'review' as const, since: '2026-02-03T08:00:00.123456+00:00' },
  };
  const prior = {
    taskId: 'task',
    kind: 'update',
    createdAt: '2026-01-02T08:00:00Z',
    id: '1',
    authorId: VASCO_AGENT_ID,
    text: 'Draft A',
  };
  // finish_vasco_task writes the draft, timestamps the review, then records the status.
  const revision = [
    {
      ...prior,
      kind: 'status',
      id: '3',
      createdAt: '2026-02-03T08:00:00.125777+00:00',
      text: 'Moved to review',
    },
    { ...prior, id: '2', createdAt: '2026-02-03T08:00:00.121123+00:00', text: 'Draft B' },
    prior,
  ];
  const history = (read: () => Promise<unknown>) =>
    api.get.mockImplementation(async (path: string) => {
      if (path === '/tasks/people') return { selfId: 'ava', people };
      if (path === '/task-comments/task') return { comments: await read() };
      return { checklist: [], attachments: [] };
    });

  it('waits for the reviewed revision before copying or approving a Vasco draft', async () => {
    history(async () => [prior]);
    copyToClipboard.mockResolvedValue(undefined);
    const { rerender } = render(
      page({ ...task, created_at: current.created_at, status: 'in_progress' }),
    );
    await screen.findByText('Draft A');
    let finish!: (items: typeof revision) => void;
    const pending = new Promise<typeof revision>((resolve) => {
      finish = resolve;
    });
    history(() => pending);
    rerender(page(current));
    const panel = within(await screen.findByRole('region', { name: 'In review' }));
    expect(panel.queryByText('Draft A')).toBeNull();
    expect(panel.queryByText('Copy draft')).toBeNull();
    expect(locked('Approve and complete')).toBe(true);
    click('Approve and complete');
    expect(api.patch).not.toHaveBeenCalled();
    finish(revision);
    await panel.findByText('Draft B');
    click('Copy draft');
    expect(copyToClipboard).toHaveBeenCalledWith('Draft B');
    click('Approve and complete');
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/tasks/task', {
        expected_updated_at: current.updated_at,
        status: 'completed',
      }),
    );
  });

  it.each(['failed', 'outdated', 'empty'])(
    'requires the current draft when history is %s, with a way to retry',
    async (problem) => {
      history(async () => {
        if (problem === 'failed') throw new Error('Unavailable');
        return problem === 'empty' ? [] : [prior];
      });
      render(page(current));
      await screen.findByText('Waiting for you');
      const panel = within(await screen.findByRole('region', { name: 'In review' }));
      const retry = await panel.findByRole('button', { name: 'Retry draft' });
      expect(panel.queryByText('Copy draft')).toBeNull();
      expect(locked('Approve and complete')).toBe(true);
      history(async () => revision);
      fireEvent.click(retry);
      await panel.findByText('Draft B');
      expect(locked('Approve and complete')).toBe(false);
    },
  );

  it.each(['failed history', 'Vasco update only', 'Vasco status'])(
    'keeps approval locked when the agent lookup is missing (%s)',
    async (problem) => {
      history(async () => {
        if (problem === 'failed history') throw new Error('Unavailable');
        return problem === 'Vasco status' ? revision : [prior];
      });
      const { rerender } = render(page({ ...current, agent: undefined }));
      const panel = within(await screen.findByRole('region', { name: 'In review' }));
      await panel.findByText('Waiting for you');
      await panel.findByRole('button', { name: /Retry (draft|review)/ });
      expect(panel.queryByText('Copy draft')).toBeNull();
      expect(locked('Approve and complete')).toBe(true);
      history(async () => revision);
      rerender(page(current));
      await panel.findByText('Draft B');
      expect(locked('Approve and complete')).toBe(false);
    },
  );

  it('waits if the agent and task reads disagree on whether the draft is in review', async () => {
    history(async () => []);
    const { rerender } = render(
      page({ ...current, agent: { ...current.agent, state: 'working' } }),
    );
    const panel = within(await screen.findByRole('region', { name: 'In review' }));
    await panel.findByText('Waiting for you');
    await panel.findByRole('button', { name: 'Retry draft' });
    expect(locked('Approve and complete')).toBe(true);
    history(async () => revision);
    rerender(page(current));
    await panel.findByText('Draft B');
    expect(locked('Approve and complete')).toBe(false);
  });

  const external = {
    ...revision[0],
    authorId: '43405150-6450-48fa-a213-4b9682872e62',
    authorName: 'Vasco (agent)',
  };
  it('uses the status actor when a connected agent is also called Vasco', async () => {
    history(async () => [external, prior]);
    render(page(current));
    await screen.findByText('Waiting for you');
    await waitFor(() => expect(locked('Approve and complete')).toBe(false));
    expect(screen.queryByText('Copy draft')).toBeNull();
    click('Approve and complete');
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/tasks/task', {
        expected_updated_at: current.updated_at,
        status: 'completed',
      }),
    );
  });

  it.each([
    { ...external, kind: 'update' },
    { ...external, authorId: undefined },
    { ...external, createdAt: undefined },
    { ...external, createdAt: '2026-02-03T08:00:00.123455+00:00' },
  ])(
    'blocks approval without a confirmed status for this agent revision ($kind, $createdAt, $authorId)',
    async (entry) => {
      history(async () => [entry, prior]);
      render(page({ ...current, agent: { ...current.agent, name: 'Connected agent' } }));
      await screen.findByText('Waiting for you');
      const panel = within(await screen.findByRole('region', { name: 'In review' }));
      await panel.findByRole('button', { name: /Retry/ });
      expect(locked('Approve and complete')).toBe(true);
      expect(panel.queryByText('Copy draft')).toBeNull();
      click('Approve and complete');
      expect(api.patch).not.toHaveBeenCalled();
    },
  );

  it('allows the latest human review to supersede an old Vasco update', async () => {
    history(async () => [{ ...revision[0], authorId: 'ben' }, ...revision]);
    render(page({ ...current, agent: undefined }));
    await screen.findByText('Waiting for you');
    await waitFor(() => expect(locked('Approve and complete')).toBe(false));
    expect(screen.queryByText('Copy draft')).toBeNull();
  });

  it('sends a task back to To do with what still needs doing, saved as an update', async () => {
    api.post.mockImplementation(async (path: string) =>
      path === '/task-comments/task' ? { comment: { id: 'c1', taskId: 'task' } } : task,
    );
    render(page({ ...waiting, reviewer_id: 'ava', created_at: '2026-01-01' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send back' }));
    expect(locked('Send back')).toBe(true);
    choose('What still needs doing', 'Add the fee table');
    click('Send back');
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/tasks/task', { ...stamp, status: 'in_progress' }),
    );
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/task-comments/task',
        { comment: { text: 'Sent back: Add the fee table' }, expectedCreatedAt: '2026-01-01' },
        expect.anything(),
      ),
    );
  });
});
