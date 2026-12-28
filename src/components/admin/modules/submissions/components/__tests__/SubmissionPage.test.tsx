/** One submission as a page: what they sent, its task, its history and what can be done with it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act as settle, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import type { Submission, SubmissionTask } from '../../types';

const { toast, tasks, canDo } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
  tasks: { getTask: vi.fn(), getChecklist: vi.fn(), getComments: vi.fn() },
  canDo: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('../SubmissionClient', () => ({ SubmissionClient: () => <p>Which client</p> }));
vi.mock('../../../tasks/api', () => ({ TasksAPI: tasks }));
vi.mock('../../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ permissions: {}, canDo }),
}));

import { SubmissionNotes } from '../SubmissionNotes';
import { SubmissionPage } from '../SubmissionPage';

const submission: Submission = {
  id: 'abcd-8f21',
  type: 'contact',
  status: 'new',
  sourceChannel: 'website_form',
  payload: { service: 'retirement-planning', message: 'Please call me', phone: '082 555 0187' },
  submitterName: 'Thandi Nkosi',
  submitterEmail: 'thandi@example.com',
  submittedAt: '2026-03-24T10:00:00Z',
  updatedAt: '2026-03-24T10:00:00Z',
};
const task: SubmissionTask = {
  id: 't-1',
  status: 'in_progress',
  madeAt: '2026-03-24T10:30:00Z',
  madeBy: 's-1',
  maker: 'Shawn Example',
  ownerId: 's-1',
  owner: 'Shawn Example',
  reviewer: 'Lerato Mokoena',
};
const tasked = (more: Partial<SubmissionTask> = {}, status: Submission['status'] = 'pending') => ({
  status,
  task: { ...task, ...more },
});
const signUp: Partial<Submission> = {
  type: 'client_signup',
  sourceChannel: 'client_portal',
  payload: { userId: 'u-1', applicationNumber: 'APP-2026-0004', applicationStatus: 'draft' },
};

const act = {
  onClose: vi.fn(),
  onStatusChange: vi.fn(),
  onNotesChange: vi.fn(),
  onMakeTask: vi.fn(),
  onDelete: vi.fn(),
};
const Address = () => <output>{useLocation().search}</output>;
const show = (changes: Partial<Submission> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Address />
        <SubmissionPage submission={{ ...submission, ...changes }} {...act} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const button = (name: string) => screen.queryByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name)!);
const menu = async () => {
  fireEvent.pointerDown(button('More submission actions')!, { button: 0, ctrlKey: false });
  return (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
};
const card = (title: string) =>
  within(screen.getByRole('heading', { level: 2, name: title }).closest('section')!);
const facts = (title: string) =>
  Object.fromEntries(
    card(title)
      .queryAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]),
  );

beforeEach(() => {
  vi.resetAllMocks();
  canDo.mockReturnValue(true);
  act.onNotesChange.mockResolvedValue({ success: true });
  tasks.getTask.mockResolvedValue({ title: 'Send the statement', due_date: '2026-12-23' });
  tasks.getChecklist.mockResolvedValue([{ completed: true }, { completed: false }]);
  tasks.getComments.mockResolvedValue([]);
});

describe('what came in', () => {
  it('says what it is, who sent it and how to reach them', () => {
    show();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Contact form from Thandi Nkosi' }),
    ).toBeTruthy();
    expect(
      screen.getByText(/^Retirement planning · Received from the website on 24 Mar 2026 at /),
    ).toBeTruthy();
    expect(screen.getByText(/· SUB-•••8f21$/)).toBeTruthy();
    expect(facts('What they sent')).toEqual({
      Name: 'Thandi Nkosi',
      Email: 'thandi@example.com',
      Phone: '082 555 0187',
      Service: 'Retirement planning',
      Message: 'Please call me',
    });
    expect(screen.getByRole('link', { name: 'thandi@example.com' }).getAttribute('href')).toBe(
      'mailto:thandi@example.com',
    );
    expect(screen.getByRole('link', { name: '082 555 0187' }).getAttribute('href')).toBe(
      'tel:0825550187',
    );
    expect(button('Download PDF')).toBeTruthy();
    expect(screen.getByText('Which client')).toBeTruthy();
    press('Back to submissions');
    expect(act.onClose).toHaveBeenCalledOnce();
  });

  it('uses their email address, or nothing, when they gave no name', () => {
    const { unmount } = show({ submitterName: '' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Contact form from thandi@example.com',
    );
    unmount();
    show({ submitterName: undefined, submitterEmail: undefined });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Contact form');
  });

  it('gives the answers of a quote their own headings, in the order of the form', () => {
    const productDetails = {
      phase: 2,
      health_disclosures: { has_conditions: false },
      risk_needs: { life_cover: { selected: true, amount: 100000 } },
    };
    show({
      type: 'quote',
      payload: { service: 'risk-management', productName: 'Risk Management', productDetails },
    });
    const sent = card('What they sent');
    expect(sent.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      'What they sent',
      'Cover',
      'Health',
    ]);
    expect(facts('What they sent')).toEqual({
      Name: 'Thandi Nkosi',
      Email: 'thandi@example.com',
      Product: 'Risk Management',
      'Life Cover': 'R100,000',
      'Chronic conditions': 'No',
    });
  });
});

describe('without a task', () => {
  // The buttons fill a phone's width, and the menu used to drop to a line by itself.
  it('keeps the menu apart from the buttons, which may wrap', () => {
    show();
    const buttons = button('Make a task')!.parentElement!;
    expect(buttons.contains(button('Mark handled without a task'))).toBe(true);
    expect(button('More submission actions')!.parentElement).not.toBe(buttons);
  });

  it('makes one, once', async () => {
    let done = () => {};
    act.onMakeTask.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    show();
    expect(screen.getByText('Open · no task yet')).toBeTruthy();
    expect(card('Task').getByText(/^No task yet\./)).toBeTruthy();
    press('Make a task');
    press('Making the task');
    press('Mark handled without a task');
    expect(act.onMakeTask).toHaveBeenCalledExactlyOnceWith('abcd-8f21');
    expect(act.onStatusChange).not.toHaveBeenCalled();
    done();
    await waitFor(() => expect(button('Make a task')).toBeTruthy());
    expect(tasks.getTask).not.toHaveBeenCalled();
    // The line under the title already says when it came in.
    expect(screen.queryByRole('heading', { name: 'History' })).toBeNull();
  });

  it('is marked handled, or archived, by hand', async () => {
    show();
    press('Mark handled without a task');
    expect(act.onStatusChange).toHaveBeenCalledWith('abcd-8f21', 'completed');
    await waitFor(() => expect(button('Make a task')!.hasAttribute('disabled')).toBe(false));
    expect(await menu()).toEqual(['Archive', 'Delete']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }));
    expect(act.onStatusChange).toHaveBeenLastCalledWith('abcd-8f21', 'archived');
  });

  it('says when it was handled, and opens it again', async () => {
    show({ status: 'completed', completedAt: '2026-03-25T09:00:00Z' });
    expect(screen.getByText('Handled')).toBeTruthy();
    expect(card('Task').getByText('Handled without a task on 25 Mar 2026.')).toBeTruthy();
    expect(
      card('History')
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringContaining('Received from the website'),
      expect.stringContaining('Marked as handled without a task'),
    ]);
    expect(button('Make a task')).toBeNull();
    press('Reopen');
    expect(act.onStatusChange).toHaveBeenCalledWith('abcd-8f21', 'new');
    await waitFor(() => expect(button('Reopen')!.hasAttribute('disabled')).toBe(false));
  });

  it('is not archived twice', async () => {
    show({ status: 'archived' });
    expect(card('Task').getByText('Archived without a task.')).toBeTruthy();
    expect(button('Reopen')).toBeTruthy();
    expect(await menu()).toEqual(['Delete']);
  });
});

describe('with a task', () => {
  it('says where the task is, and leaves nothing to move by hand', async () => {
    show(tasked());
    expect(screen.getByText('Open · task in To do')).toBeTruthy();
    const link = await screen.findByRole('link', { name: 'Send the statement' });
    expect(link.getAttribute('href')).toBe('?module=tasks&task=t-1');
    expect(facts('Task')).toEqual({
      Column: 'To do',
      'Assigned to': 'SEShawn Example',
      Reviewer: 'Lerato Mokoena',
      Due: '23 Dec 2026',
      Checklist: '1 of 2 ticked',
    });
    expect(screen.getByText(/^When Lerato Mokoena approves the task in Review, /)).toBeTruthy();
    expect(screen.queryByText(/^Agents never/)).toBeNull();
    for (const name of ['Make a task', 'Mark handled without a task', 'Reopen'])
      expect(button(name)).toBeNull();
    expect(await menu()).toEqual(['Delete']);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.click(await screen.findByRole('button', { name: 'Open the task' }));
    expect(screen.getByText('?module=tasks&task=t-1')).toBeTruthy();
  });

  it('shows the agent that has it', () => {
    show(tasked({ agent: { name: 'Claude', state: 'help', since: '' } }));
    expect(card('Task').getByText('Claude needs help')).toBeTruthy();
    expect(facts('Task')['Assigned to']).toBe('Claude');
    expect(screen.getByText(/^Agents never contact a client\./)).toBeTruthy();
  });

  it('goes back to its owner once the agent has sent it for review', () => {
    const agent = { name: 'Claude', state: 'review', since: '' } as const;
    show(tasked({ status: 'awaiting_approval', agent }));
    expect(screen.getByText('Open · task in Review')).toBeTruthy();
    expect(facts('Task')['Assigned to']).toBe('SEShawn Example');
    expect(screen.queryByText(/Claude/)).toBeNull();
  });

  it.each<[string, Partial<Submission>, string]>([
    [
      'completed',
      tasked({ status: 'completed', completedAt: '2026-03-26T09:00:00Z' }, 'completed'),
      'Handled on 26 Mar 2026, when its task was completed.',
    ],
    [
      'archived',
      tasked({ status: 'archived' }, 'archived'),
      'Its task was archived before it was completed.',
    ],
    [
      'has no reviewer yet',
      tasked({ reviewer: undefined }),
      'When its reviewer approves the task in Review, this moves to Handled by itself. If the task is sent back, it stays open.',
    ],
  ])('says how it ends when the task is %s', (_, changes, line) => {
    show(changes);
    expect(card('Task').getByText(line)).toBeTruthy();
  });

  it('says when nobody has it, and stays quiet about an owner who has left', () => {
    const { unmount } = show(tasked({ owner: undefined, ownerId: undefined }));
    expect(facts('Task')['Assigned to']).toBe('Unassigned');
    unmount();
    show(tasked({ owner: undefined }));
    expect(facts('Task')['Assigned to']).toBe('');
  });

  it('tells its history from the start, with the newest of the task', async () => {
    const entry = (n: number, more = {}) => ({
      id: String(n),
      kind: 'update',
      text: 'Update ' + n,
      authorName: 'Shawn Example',
      createdAt: `2026-03-25T09:${10 + n}:00Z`,
      ...more,
    });
    const rows = Array.from({ length: 12 }, (_, i) => entry(12 - i));
    tasks.getComments.mockResolvedValue([...rows, entry(0, { kind: 'created', text: 'Created' })]);
    show(tasked());
    await screen.findByText('Update 12');
    const said = card('History')
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(said).toHaveLength(13);
    expect(said[0]).toContain('Received from the website');
    expect(said[1]).toContain('Made a taskShawn Example');
    expect(said[2]).toBe('2 earlier on the task, not shown here');
    expect(said[3]).toContain('Update 3Shawn Example');
    expect(said[12]).toContain('Update 12');
  });

  it('says when it made itself', () => {
    show(tasked({ madeBy: undefined, maker: undefined }));
    expect(screen.getByText('Task made automatically')).toBeTruthy();
  });

  it('keeps the page when the task cannot be read, and tries again', async () => {
    tasks.getChecklist.mockRejectedValueOnce(new Error('down'));
    show(tasked());
    expect((await screen.findByRole('alert')).textContent).toContain('Could not load the task.');
    expect(screen.getByText(/own history could not be loaded/)).toBeTruthy();
    expect(facts('Task').Column).toBe('To do');
    press('Try again');
    expect(await screen.findByRole('link', { name: 'Send the statement' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('asks To-Do for nothing without its permission', () => {
    canDo.mockImplementation((module: string) => module !== 'tasks');
    show(tasked());
    expect(facts('Task').Column).toBe('To do');
    expect(screen.queryByLabelText('Loading the task')).toBeNull();
    expect(tasks.getTask).not.toHaveBeenCalled();
  });
});

it('sends a sign-up to Applications, with nothing to do here', async () => {
  show(signUp);
  expect(screen.getByText('In Applications')).toBeTruthy();
  // The status saved with it is the one it had on the day they signed up.
  expect(facts('Application')).toEqual({
    Number: 'APP-2026-0004',
    'Account type': 'Personal client',
  });
  for (const name of ['Client', 'Task', 'History'])
    expect(screen.queryByRole('heading', { name })).toBeNull();
  expect(screen.queryByText('Which client')).toBeNull();
  for (const name of ['Make a task', 'Mark handled without a task', 'Reopen'])
    expect(button(name)).toBeNull();
  expect(await menu()).toEqual(['Delete']);
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  fireEvent.click(await screen.findByRole('button', { name: 'View in Applications' }));
  expect(screen.getByText('?module=applications&status=incomplete')).toBeTruthy();
  press('Open client profile');
  expect(screen.getByText('?module=clients&clientId=u-1')).toBeTruthy();
});

it('saves internal notes only once they change, and keeps them when that fails', async () => {
  show({ notes: 'First call' });
  const notes = screen.getByRole('textbox', { name: 'Internal notes' });
  expect(button('Save notes')).toBeNull();
  fireEvent.change(notes, { target: { value: 'Called back' } });
  act.onNotesChange.mockResolvedValueOnce({ success: false });
  press('Save notes');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to save notes'));
  expect((notes as HTMLTextAreaElement).value).toBe('Called back');
  press('Save notes');
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Notes saved'));
  expect(act.onNotesChange).toHaveBeenLastCalledWith('abcd-8f21', 'Called back');
});

it('asks before it deletes', async () => {
  show();
  await menu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  await screen.findByRole('alertdialog');
  press('Cancel');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(act.onDelete).not.toHaveBeenCalled();
  await menu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  await screen.findByRole('alertdialog');
  press('Delete');
  await waitFor(() => expect(act.onDelete).toHaveBeenCalledWith('abcd-8f21'));
});

it.each([
  [{ applicationId: 'app-1', applicationStatus: 'draft' }, '&status=incomplete&application=app-1'],
  [{ applicationId: 'app-1', applicationStatus: 'submitted' }, '&application=app-1'],
  [{ applicationStatus: 'in_progress' }, '&status=incomplete'],
  [{ applicationId: '../other' }, ''],
  [{}, ''],
])('opens the application of the person who signed up (%j)', (payload, address) => {
  show({ ...signUp, payload });
  press('View in Applications');
  expect(screen.getByText('?module=applications' + address)).toBeTruthy();
});

it.each([true, false])(
  'keeps what was typed in the notes while they save (saved: %s)',
  async (success) => {
    let finish!: (result: { success: boolean }) => void;
    const save = vi.fn(() => new Promise<{ success: boolean }>((resolve) => (finish = resolve)));
    const notes = (saved: string) => <SubmissionNotes notes={saved} onSave={save} />;
    const { rerender } = render(notes('First call'));
    const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Internal notes' });
    fireEvent.change(box, { target: { value: 'Left a message' } });
    press('Save notes');
    // The list shows the new notes at once, and the old ones again if the save fails.
    rerender(notes('Left a message'));
    if (success) fireEvent.change(box, { target: { value: 'Left a message, call Monday' } });
    else rerender(notes('First call'));
    await settle(async () => finish({ success }));
    expect(box.value).toBe(success ? 'Left a message, call Monday' : 'Left a message');
    press('Save notes');
    expect(save).toHaveBeenLastCalledWith(box.value);
    await settle(async () => finish({ success: true }));
  },
);
