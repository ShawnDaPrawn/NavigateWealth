import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient as render, screen, waitFor } from '@/test/utils';
import type { Task } from '../../types';
import { TaskPage } from '../TaskPage';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('@/utils/api', () => ({ api }));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: {} }) }));
vi.mock('../../../communication', () => ({ communicationApi: {} }));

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
  it('sets one owner, separate reviewers and multiple collaborators when creating', async () => {
    render(<TaskPage mode="create" canEdit={false} onClose={vi.fn()} />);
    await screen.findByText('Assign to me');
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: task.title } });
    click('Assign to me');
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
