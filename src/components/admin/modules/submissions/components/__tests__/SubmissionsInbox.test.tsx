/** The rows of the inbox: who each is from, whose task it is, and what the reader may see. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { InboxClient, Submission, SubmissionTask } from '../../types';

const { listClients, canDo } = vi.hoisted(() => ({ listClients: vi.fn(), canDo: vi.fn() }));
vi.mock('../../api', () => ({ submissionsApi: { listClients } }));
vi.mock('../../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ permissions: {}, canDo }),
}));
vi.mock('../../../../../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));

import { SubmissionsInbox } from '../SubmissionsInbox';

const sub = (id: string, more: Partial<Submission> = {}): Submission => ({
  id,
  type: 'contact',
  status: 'new',
  sourceChannel: 'website_form',
  payload: {},
  submitterName: 'Thandi Nkosi',
  submitterEmail: 'thandi@example.com',
  submittedAt: '2026-12-18T07:05:00Z',
  updatedAt: '2026-12-18T07:05:00Z',
  ...more,
});
const found = (more: Partial<InboxClient> = {}): InboxClient => ({
  client: null,
  unavailable: false,
  possible: 0,
  ...more,
});
const thandi = { id: 'c1', name: 'Thandi Nkosi', reference: 'NAV-ZA-0187' };
const view = (submissions: Submission[]) => {
  const props = {
    submissions,
    show: 'all' as const,
    onShow: vi.fn(),
    type: 'all' as const,
    onType: vi.fn(),
    makingId: null,
    onView: vi.fn(),
    onMakeTask: vi.fn(),
    onStatusChange: vi.fn(),
    onDelete: vi.fn(),
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SubmissionsInbox {...props} />
    </QueryClientProvider>,
  );
  return props;
};
const figure = (label: string) => screen.getByText(label).parentElement!.textContent;

beforeEach(() => {
  vi.resetAllMocks();
  canDo.mockReturnValue(true);
  listClients.mockResolvedValue({});
});

describe('who it is from', () => {
  it.each([
    ['a client', {}, found({ client: thandi }), 'Client · NAV-ZA-0187'],
    [
      'a client under another name',
      { submitterName: 'T' },
      found({ client: thandi }),
      'Client · Thandi Nkosi · NAV-ZA-0187',
    ],
    [
      'a client with no number',
      {},
      found({ client: { id: 'c1', name: 'thandi nkosi' } }),
      'Client',
    ],
    ['one possible client', {}, found({ possible: 1 }), '1 possible client: check'],
    ['several', {}, found({ possible: 2 }), '2 possible clients: check'],
    [
      'a client the reader may not open',
      {},
      found({ unavailable: true }),
      'A client whose record you cannot open',
    ],
    ['nobody we know', {}, found(), 'New lead'],
  ])('names %s', async (_, submission, answer, line) => {
    listClients.mockResolvedValue({ s1: answer });
    view([sub('s1', submission)]);
    expect(await screen.findByText(line)).toBeTruthy();
    expect(screen.queryByText('thandi@example.com')).toBeNull();
  });

  it('asks for no client, and shows the address, without the Clients permission', () => {
    canDo.mockImplementation((module: string) => module !== 'clients');
    view([sub('s1')]);
    expect(screen.getByText('thandi@example.com')).toBeTruthy();
    expect(listClients).not.toHaveBeenCalled();
  });

  it('says so when the clients cannot be read, and tries again', async () => {
    listClients.mockRejectedValueOnce(new Error('down'));
    view([sub('s1')]);
    const alert = await screen.findByRole('alert');
    expect(screen.queryByText('New lead')).toBeNull();
    listClients.mockResolvedValue({ s1: found({ client: thandi }) });
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Client · NAV-ZA-0187')).toBeTruthy();
  });

  it('counts those that need a client match, and finds a client by number', async () => {
    listClients.mockResolvedValue({ s1: found({ client: thandi }), s2: found({ possible: 2 }) });
    view([sub('s1'), sub('s2', { submitterName: 'J Botha' })]);
    await waitFor(() => expect(figure('Waiting for a task')).toContain('1 needs a client match'));
    fireEvent.change(screen.getByLabelText('Search submissions'), { target: { value: '0187' } });
    expect(screen.getByRole('button', { name: 'Thandi Nkosi' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'J Botha' })).toBeNull();
  });
});

describe('whose task it is', () => {
  const task = (more: Partial<SubmissionTask>): SubmissionTask => ({
    id: 't-1',
    status: 'new',
    madeAt: '2026-12-18T08:00:00Z',
    madeBy: 'me',
    maker: 'Shawn Example',
    ownerId: 'me',
    owner: 'Lerato Mokoena',
    reviewer: 'Shawn Example',
    ...more,
  });
  const agent = { name: 'Claude', state: 'working', since: '2026-12-18T08:00:00Z' } as const;
  it.each<[string, Partial<SubmissionTask>, string]>([
    ['its owner', {}, 'To do · Lerato Mokoena'],
    ['nobody', { ownerId: undefined, owner: undefined }, 'To do · Unassigned'],
    [
      'nobody once it is done',
      { status: 'completed', ownerId: undefined, owner: undefined },
      'Completed',
    ],
    ['an owner whose name we do not have', { owner: undefined }, 'To do'],
    ['the agent that is working on it', { agent }, 'To do · Claude working'],
    [
      'the agent that needs help',
      { agent: { ...agent, state: 'help' } },
      'To do · Claude needs help',
    ],
    ['its reviewer', { status: 'awaiting_approval', agent }, 'Review · Shawn Example'],
    ['its owner once it is done', { status: 'completed', agent }, 'Completed · Lerato Mokoena'],
  ])('says it is with %s', (_, more, line) => {
    view([sub('s1', { task: task(more) })]);
    expect(screen.getByRole('link', { name: line }).getAttribute('href')).toBe(
      '?module=tasks&task=t-1',
    );
    expect(screen.getByText('Made by Shawn Example')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Open Contact form from Thandi Nkosi' }),
    ).toBeTruthy();
  });

  it('says when a task made itself, and claims nothing when the name is missing', () => {
    view([
      sub('s1', { task: task({ madeBy: undefined, maker: undefined }) }),
      sub('s2', { task: task({ maker: undefined }) }),
    ]);
    expect(screen.getAllByText('Made automatically')).toHaveLength(1);
  });

  it.each([
    ['new', 'No task yet', true],
    ['completed', 'Handled without a task', false],
    ['archived', 'Archived', false],
  ] as const)('without one, %s reads "%s"', (status, line, offered) => {
    const { onMakeTask, onView } = view([sub('s1', { status })]);
    expect(screen.getByText(line)).toBeTruthy();
    const make = screen.queryByRole('button', { name: 'Make a task for Thandi Nkosi' });
    expect(!!make).toBe(offered);
    if (make) {
      fireEvent.click(make);
      expect(onMakeTask).toHaveBeenCalledWith('s1');
      expect(onView).not.toHaveBeenCalled();
    }
  });
});

it('leaves a sign-up to Applications, with nothing to move here', async () => {
  view([sub('s1', { type: 'client_signup', status: 'pending' })]);
  fireEvent.keyDown(screen.getByRole('button', { name: /^More actions/ }), { key: 'ArrowDown' });
  const items = await screen.findAllByRole('menuitem');
  expect(items.map((item) => item.textContent)).toEqual(['Open', 'Delete']);
});

it('opens from anywhere on the row but its links and buttons', () => {
  const task = { id: 't-1', status: 'new' } as const;
  const { onView } = view([sub('s1', { task })]);
  const link = screen.getByRole('link', { name: 'To do · Unassigned' });
  link.addEventListener('click', (event) => event.preventDefault());
  fireEvent.click(link);
  expect(onView).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Contact form', { selector: 'p' }));
  expect(onView).toHaveBeenCalledTimes(1);
});

it('shows a hundred rows, and the rest when asked', () => {
  view(Array.from({ length: 130 }, (_, i) => sub('s' + i)));
  const rows = () => screen.getAllByRole('row').length - 1;
  expect(rows()).toBe(100);
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
  expect(rows()).toBe(130);
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
});
