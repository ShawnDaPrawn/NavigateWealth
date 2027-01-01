/** Making a task from a submission, through the real list and page. */
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import type { Submission } from '../types';

const { api, toast, may } = vi.hoisted(() => ({
  /** What the reader may do in To-Do. */
  may: { actions: [] as string[] },
  api: { list: vi.fn(), makeTask: vi.fn(), update: vi.fn(), getById: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../api', () => ({ submissionsApi: api }));
vi.mock('sonner', () => ({ toast }));
vi.mock('../components/SubmissionClient', () => ({ SubmissionClient: () => null }));
vi.mock('../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({
    canDo: (_module: string, action: string) => may.actions.includes(action),
  }),
}));

import { SubmissionsModule } from '../SubmissionsModule';

const sent: Submission = {
  id: 'sub_1',
  type: 'contact',
  status: 'new',
  sourceChannel: 'website_form',
  payload: { message: 'Please call me' },
  submitterName: 'Thandi Nkosi',
  submittedAt: '2026-12-18T07:05:00Z',
  updatedAt: '2026-12-18T07:05:00Z',
};
const handled = (status: 'new' | 'awaiting_approval'): Submission => ({
  ...sent,
  status: status === 'new' ? 'new' : 'pending',
  task: { id: 't-1', status },
});
const Address = () => <output data-testid="address">{useLocation().search}</output>;
const open = (client = new QueryClient()) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/admin?module=submissions']}>
        <SubmissionsModule />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const name = () => screen.findByRole('button', { name: 'Thandi Nkosi' });

beforeEach(() => {
  vi.resetAllMocks();
  may.actions = ['view', 'create'];
  api.list.mockResolvedValue([sent]);
});

it('makes the task from its page, says so, and offers to open it', async () => {
  api.makeTask.mockImplementation(async () => {
    api.list.mockResolvedValue([handled('new')]);
    return { made: true, data: handled('new') };
  });
  open();
  fireEvent.click(await name());
  fireEvent.click(await screen.findByRole('button', { name: 'Make a task' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open the task' }));
  expect(api.makeTask).toHaveBeenCalledExactlyOnceWith('sub_1');
  expect(toast.success).toHaveBeenCalledWith('Task made', { description: 'It is in To do.' });
  expect(screen.getByTestId('address').textContent).toBe('?module=tasks&task=t-1');
});

it('offers no task to somebody who may not make one', async () => {
  may.actions = ['view'];
  open();
  fireEvent.click(await screen.findByRole('button', { name: /^Open .* from Thandi Nkosi$/ }));
  expect(await screen.findByText('No task yet.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Mark handled without a task' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Make a task/ })).toBeNull();
});

it('says where the task is, without a link, to somebody who has no To-Do', async () => {
  may.actions = [];
  api.list.mockResolvedValue([handled('new')]);
  open();
  expect(await screen.findByText('To do · Unassigned')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(await name());
  expect(await screen.findByRole('button', { name: 'More submission actions' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open the task' })).toBeNull();
});

it('stays on the list when the task is made after going back', async () => {
  let answer = (_: unknown) => {};
  api.makeTask.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  open();
  fireEvent.click(await name());
  fireEvent.click(await screen.findByRole('button', { name: 'Make a task' }));
  fireEvent.click(screen.getByRole('button', { name: /Back to submissions/ }));
  answer({ made: true, data: handled('new') });
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(await name()).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open the task' })).toBeNull();
});

it('asks again on coming back, because finishing the task moved it', async () => {
  const client = new QueryClient();
  open(client).unmount();
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1));
  api.list.mockResolvedValue([handled('awaiting_approval')]);
  open(client);
  expect(await screen.findByRole('link', { name: 'Review' })).toBeTruthy();
});

it('keeps the submission as it was when the task cannot be made', async () => {
  api.makeTask.mockRejectedValue(new Error('You do not have this To-Do permission.'));
  open();
  fireEvent.click(await name());
  fireEvent.click(await screen.findByRole('button', { name: 'Make a task' }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith("Couldn't make the task", {
      description: 'You do not have this To-Do permission.',
    }),
  );
  const again = await screen.findByRole('button', { name: 'Make a task' });
  await waitFor(() => expect(again.hasAttribute('disabled')).toBe(false));
});

it('makes the task from the row, which then says where it is', async () => {
  let answer = (_: unknown) => {};
  api.makeTask.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Make a task for Thandi Nkosi' }));
  const busy = await screen.findByRole('button', { name: 'Making the task for Thandi Nkosi' });
  expect(busy.hasAttribute('disabled')).toBe(true);
  const task = { id: 't-1', status: 'new', madeAt: 'now', madeBy: 'me', maker: 'Shawn Example' };
  api.list.mockResolvedValue([
    { ...sent, task: { ...task, ownerId: 'me', owner: 'Shawn Example' } },
  ]);
  answer({ made: true, data: handled('new') });
  const link = await screen.findByRole('link', { name: 'To do · Shawn Example' });
  expect(link.getAttribute('href')).toBe('?module=tasks&task=t-1');
  expect(screen.getByText('Made by Shawn Example')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Mak/ })).toBeNull();
  expect(screen.getByTestId('address').textContent).toBe('?module=submissions');
});

it('leaves nothing to move by hand once it has a task', async () => {
  api.list.mockResolvedValue([handled('awaiting_approval')]);
  open();
  fireEvent.pointerDown(await screen.findByRole('button', { name: /More actions/ }), { button: 0 });
  const menu = await screen.findByRole('menu');
  expect(
    within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent),
  ).toEqual(['Open', 'Delete']);
});
