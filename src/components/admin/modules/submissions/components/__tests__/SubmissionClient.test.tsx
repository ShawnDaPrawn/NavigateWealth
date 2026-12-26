import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Submission, SubmissionClient as Found } from '../../types';

const { api, search, canDo, toast } = vi.hoisted(() => ({
  api: { getClient: vi.fn(), chooseClient: vi.fn() },
  search: vi.fn(),
  canDo: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../../api', () => ({ submissionsApi: api }));
vi.mock('../../../tasks/taskClientApi', async (original) => ({
  ...(await original<object>()),
  taskClientApi: { search },
}));
vi.mock('../../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ permissions: {}, canDo }),
}));
vi.mock('../../../../../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('sonner', () => ({ toast }));

import { SubmissionClient } from '../SubmissionClient';

const thandi = { id: 'c1', name: 'Thandi Nkosi', reference: 'NAV-ZA-0187' };
const sipho = { id: 'c2', name: 'Sipho Nkosi' };
const found = (more: Partial<Found> = {}): Found => ({
  client: null,
  unavailable: false,
  from: 'match',
  shared: [],
  possible: [],
  ...more,
});
const show = (answer: Found, submission: Partial<Submission> = {}) => {
  api.getClient.mockResolvedValue(answer);
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SubmissionClient submission={{ id: 'sub_1', ...submission } as Submission} />
    </QueryClientProvider>,
  );
};
const button = (name: string) => screen.queryByRole('button', { name });

beforeEach(() => {
  vi.resetAllMocks();
  canDo.mockReturnValue(true);
  api.chooseClient.mockResolvedValue(undefined);
});

it('names the client, says why, and lets staff say it is not them', async () => {
  show(found({ client: thandi, adviser: 'Shawn Example', shared: ['email', 'phone', 'name'] }));
  const link = await screen.findByRole('link', { name: /Thandi Nkosi · NAV-ZA-0187/ });
  expect(link.getAttribute('href')).toBe('?module=clients&client=c1&ctab=notes');
  expect(
    screen.getByText(
      'Same email address, phone number and name as the client record. They were not signed in, so check who you are speaking to.',
    ),
  ).toBeTruthy();
  expect(button('Find a client')).toBeNull();
  expect(screen.getByText('Adviser: Shawn Example')).toBeTruthy();

  api.getClient.mockResolvedValue(found({ from: 'staff' }));
  fireEvent.click(button('Not this client')!);
  expect(await screen.findByText('Not linked to a client.')).toBeTruthy();
  expect(api.chooseClient).toHaveBeenCalledExactlyOnceWith('sub_1', null);
  expect(toast.success).toHaveBeenCalledExactlyOnceWith('Not linked to a client');
  // Without a size of its own, a paragraph takes the website's large body text.
  for (const text of document.querySelectorAll('p')) expect(text.className).toContain('text-sm');
});

it('offers who it may be, and links the one staff choose', async () => {
  show(
    found({
      possible: [
        { client: thandi, shared: ['phone'] },
        { client: sipho, shared: ['phone', 'name'] },
      ],
    }),
  );
  expect(await screen.findByText('Same phone number')).toBeTruthy();
  expect(screen.getByText('Same phone number and name')).toBeTruthy();
  expect(button('None of these')).toBeTruthy();
  expect(button('Not this client')).toBeNull();
  fireEvent.click(button('Link Sipho Nkosi')!);
  await waitFor(() => expect(api.chooseClient).toHaveBeenCalledExactlyOnceWith('sub_1', 'c2'));
});

it('finds a client by name when nobody matched', async () => {
  search.mockResolvedValue({ clients: [thandi], more: false });
  show(found());
  expect(await screen.findByText('Nobody on the client list has these details.')).toBeTruthy();
  fireEvent.click(button('Find a client')!);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search clients' }), {
    target: { value: 'Thandi' },
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Link Thandi Nkosi · NAV-ZA-0187' }));
  await waitFor(() => expect(api.chooseClient).toHaveBeenCalledWith('sub_1', 'c1'));
});

describe('where it cannot be changed', () => {
  it.each([
    ['session', 'They were signed in to the client portal.'],
    ['task', 'Linked on its task.'],
  ] as const)('says who decided (%s)', async (from, words) => {
    show(found({ from, client: thandi }), { task: { id: 't1', status: 'new' } });
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('only names the client to staff who may not change tasks', async () => {
    canDo.mockImplementation((module: string) => module === 'clients');
    show(found({ possible: [{ client: thandi, shared: ['phone'] }] }));
    expect(await screen.findByRole('link', { name: /Thandi Nkosi/ })).toBeTruthy();
    expect(screen.queryAllByRole('button')).toEqual([]);
  });
});

it('says a client is linked without naming one you may not open', async () => {
  show(found({ from: 'staff', unavailable: true }));
  expect(
    await screen.findByText('It is linked to a client whose record you cannot open.'),
  ).toBeTruthy();
});

it('asks for nothing and shows nothing without the Clients permission', () => {
  canDo.mockReturnValue(false);
  const { container } = show(found({ client: thandi }));
  expect(container.innerHTML).toBe('');
  expect(api.getClient).not.toHaveBeenCalled();
});

it('says when it could not load, and why a change was refused', async () => {
  show(found({ client: thandi, shared: ['email'] }));
  api.chooseClient.mockRejectedValue(new Error('It has a task. Change the client there.'));
  fireEvent.click(await screen.findByRole('button', { name: 'Not this client' }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith("Couldn't change the client", {
      description: 'It has a task. Change the client there.',
    }),
  );
  expect(await screen.findByRole('link', { name: /Thandi Nkosi/ })).toBeTruthy();
});

it.each<[string, Partial<Found>]>([
  ['Matched', { client: thandi, shared: ['email'] }],
  ['Linked', { client: thandi, from: 'staff' }],
  ['Linked', { unavailable: true, from: 'task' }],
  ['Check', { possible: [{ client: sipho, shared: ['name'] }] }],
  ['New lead', {}],
  ['Not linked', { from: 'staff' }],
])('says how sure it is in a word: %s', async (word, answer) => {
  show(found(answer));
  expect(await screen.findByText(word)).toBeTruthy();
});
