/**
 * Procedures in the Agent Hub: read, edit and publish, moved here from
 * To-Do → Skills with the behaviour that list had; and procedures agents
 * suggested, reviewed in the same editor.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../../../../utils/api/client';
import type { ManualRecord } from '../../../../../shared/operating-manual';
import type { ProcedureSuggestion } from '../../../../../shared/password-manager';
import { PasswordManagerModule } from '../PasswordManagerModule';

vi.mock('../../../../../utils/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const ID = '1421b4e2-0bf4-4b9c-b1ae-74d0500d6e93';
const SID = '6d1c2b3a-4f5e-4a6b-9c8d-7e6f5a4b3c2d';
let waiting: ProcedureSuggestion[] = [];
const suggestion = (over: Partial<ProcedureSuggestion> = {}): ProcedureSuggestion => ({
  id: SID,
  revision: 'rev-1',
  procedureId: ID,
  baseVersion: 1,
  baseTitle: 'Review statement',
  title: 'Review statement',
  category: 'Investments',
  whenToUse: 'At review',
  requirements: '',
  steps: ['Check date', 'Confirm receipt', 'File the note'],
  stopWhen: 'Dates differ',
  completion: 'Delivered',
  note: 'Staff forget to file the note.',
  connectionId: 'agent',
  connectionName: 'Claude',
  suggestedAt: '2026-12-21T10:00:00Z',
  ...over,
});
const record = (): ManualRecord => ({
  id: ID,
  title: 'Review statement',
  category: 'Investments',
  state: 'published',
  version: 2,
  publishedVersion: 2,
  steps: ['Check date', 'Confirm receipt'],
  stopWhen: 'Dates differ',
  whenToUse: 'At review',
  requirements: '',
  completion: 'Delivered',
  updatedAt: '2026-12-14T09:00:00Z',
  serviceId: null,
  agentIds: [],
  vasco: false,
});

beforeEach(() => {
  vi.resetAllMocks();
  waiting = [];
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/operating-manual/skills/' + ID) return record();
    if (path === '/operating-manual/skills/options')
      return {
        agents: [{ name: 'Desk', id: 'agent', serviceIds: ['ag'] }],
        services: [{ name: 'Other', id: 'other' }],
      };
    if (path === '/operating-manual/library') return { items: [record()], more: false };
    if (path === '/password-vault') return { items: [] };
    if (path === '/password-vault/services') return { items: [] };
    if (path === '/password-vault/skills') return { items: [] };
    if (path === '/password-vault/approvals') return { items: [] };
    if (path === '/password-vault/suggestions') return { items: [], more: false };
    if (path === '/password-vault/procedure-suggestions') return { items: waiting, more: false };
    if (path === '/password-vault/connections') return { items: [], aiPaused: false };
    throw new Error('unexpected GET ' + path);
  });
});
afterEach(cleanup);

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}
function open(procedure: string, address = '&procedure=' + procedure) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = (
    <>
      <PasswordManagerModule />
      <Search />
    </>
  );
  const router = createMemoryRouter([{ path: '/admin', element: page }], {
    initialEntries: ['/admin?module=password-manager&tab=skills' + address],
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return client;
}
const address = () => screen.getByTestId('search').textContent;

it('reads a published procedure with numbered steps, without loading sharing options', async () => {
  open(ID);
  expect(await screen.findByRole('heading', { level: 1, name: 'Review statement' })).toBeDefined();
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByText(/Dates differ/)).toBeDefined();
  expect(screen.getByText('Published v2')).toBeDefined();
  expect(vi.mocked(api.get).mock.calls.map(([p]) => p)).not.toContain(
    '/operating-manual/skills/options',
  );
});

it('opens the skill list for an address that is not a procedure, and never reads it', async () => {
  open('options');
  expect(await screen.findByText('Review statement')).toBeDefined();
  expect(screen.getByRole('heading', { level: 1, name: 'Agent Hub' })).toBeDefined();
  expect(vi.mocked(api.get).mock.calls.map(([p]) => p)).not.toContain(
    '/operating-manual/skills/options',
  );
});

it('drops old agents when the system changes, confirms, publishes and returns to Skills', async () => {
  vi.mocked(api.post).mockResolvedValue({ ...record(), version: 3 });
  open(ID);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit procedure' }));
  fireEvent.click(await screen.findByLabelText('Desk'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'other' } });
  expect(screen.queryByText('Desk')).toBeNull();
  fireEvent.click(screen.getByLabelText('Share with team Vasco'));
  fireEvent.click(screen.getByText('Approve and publish'));
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText('Publish'));
  await waitFor(() => expect(address()).toBe('?module=password-manager&tab=skills'));
  expect(api.post).toHaveBeenCalledWith(
    '/operating-manual/skills',
    expect.objectContaining({
      id: ID,
      version: 2,
      state: 'published',
      skill: expect.objectContaining({ serviceId: 'other', agentIds: [], vasco: true }),
    }),
    expect.anything(),
  );
});

it('keeps a new procedure private as a draft and keeps a failed save for retry', async () => {
  vi.mocked(api.post).mockRejectedValueOnce(new Error('No connection'));
  open('new');
  expect(await screen.findByRole('heading', { level: 1, name: 'New procedure' })).toBeDefined();
  fireEvent.change(await screen.findByLabelText(/Skill name/), { target: { value: 'Review' } });
  fireEvent.click(screen.getByText('Save draft'));
  expect(await screen.findByText(/No connection/)).toBeDefined();
  expect(screen.getByDisplayValue('Review')).toBeDefined();
  expect(vi.mocked(api.post).mock.calls[0][1]).toMatchObject({
    id: null,
    version: 0,
    state: 'draft',
    skill: { agentIds: [], vasco: false },
  });
});

it('goes back to the skill list from a procedure', async () => {
  open(ID);
  fireEvent.click(await screen.findByRole('button', { name: 'Back to skills' }));
  await waitFor(() => expect(address()).toBe('?module=password-manager&tab=skills'));
  expect(await screen.findByRole('heading', { level: 1, name: 'Agent Hub' })).toBeDefined();
});

it('reviews a suggested change in the editor, publishes it with the procedure’s sharing, then settles it', async () => {
  waiting = [suggestion()];
  vi.mocked(api.post).mockResolvedValue({ success: true });
  open('', '');
  expect(
    await screen.findByText('1 skill suggested by an agent is waiting for you.'),
  ).toBeDefined();
  expect(screen.getByText(/Procedure · suggested by Claude · a change/)).toBeDefined();
  fireEvent.click(screen.getAllByText('Review statement')[0]);
  expect(address()).toBe('?module=password-manager&tab=skills&procedureSuggestion=' + SID);

  expect(
    await screen.findByRole('heading', { level: 1, name: 'Review a suggested procedure' }),
  ).toBeDefined();
  expect(await screen.findByText(/It changes the procedure “Review statement”/)).toBeDefined();
  expect(screen.getByText('Version 2 was published after the agent read it.')).toBeDefined();
  expect(screen.getByText('Staff forget to file the note.')).toBeDefined();
  expect(await screen.findByDisplayValue(/File the note/)).toBeDefined();
  fireEvent.click(screen.getByText('Approve and publish'));
  fireEvent.click(await screen.findByText('Publish'));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/password-vault/procedure-suggestions/' + SID + '/settled',
      { revision: 'rev-1', outcome: 'published' },
      expect.anything(),
    ),
  );
  expect(api.post).toHaveBeenCalledWith(
    '/operating-manual/skills',
    {
      id: ID,
      version: 2,
      state: 'published',
      skill: {
        title: 'Review statement',
        category: 'Investments',
        whenToUse: 'At review',
        requirements: '',
        steps: ['Check date', 'Confirm receipt', 'File the note'],
        stopWhen: 'Dates differ',
        completion: 'Delivered',
        serviceId: null,
        agentIds: [],
        vasco: false,
      },
    },
    expect.anything(),
  );
  await waitFor(() => expect(address()).toBe('?module=password-manager&tab=skills'));
});

it('keeps the reviewer’s edits when the agent sends newer text, and publishes only what was seen', async () => {
  waiting = [suggestion()];
  vi.mocked(api.post).mockResolvedValue({ success: true });
  const client = open('', '&procedureSuggestion=' + SID);
  const name = await screen.findByLabelText(/Skill name/);
  fireEvent.change(name, { target: { value: 'Review a statement' } });

  // The agent revises it; the list's next refresh brings the newer revision.
  waiting = [suggestion({ revision: 'rev-2', steps: ['Something else'] })];
  await client.invalidateQueries();
  expect(await screen.findByText('The agent sent newer text.')).toBeDefined();
  expect(screen.getByDisplayValue('Review a statement')).toBeDefined();
  expect(screen.getByDisplayValue(/File the note/)).toBeDefined();

  fireEvent.click(screen.getByText('Approve and publish'));
  fireEvent.click(await screen.findByText('Publish'));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/password-vault/procedure-suggestions/' + SID + '/settled',
      { revision: 'rev-1', outcome: 'published' },
      expect.anything(),
    ),
  );
});

it('shows the newer text only when the reviewer asks for it', async () => {
  waiting = [suggestion()];
  const client = open('', '&procedureSuggestion=' + SID);
  expect(await screen.findByDisplayValue(/File the note/)).toBeDefined();
  waiting = [suggestion({ revision: 'rev-2', steps: ['Something else'] })];
  await client.invalidateQueries();
  fireEvent.click(await screen.findByRole('button', { name: 'Show the newer text' }));
  expect(await screen.findByDisplayValue('Something else')).toBeDefined();
  expect(screen.queryByText('The agent sent newer text.')).toBeNull();
});

it('discards a suggested new procedure after asking, without writing to the manual', async () => {
  waiting = [suggestion({ procedureId: null, baseVersion: null, baseTitle: null })];
  vi.mocked(api.post).mockResolvedValue({ success: true });
  open('', '&procedureSuggestion=' + SID);
  expect(await screen.findByText(/It adds a procedure/)).toBeDefined();
  expect(vi.mocked(api.get).mock.calls.map(([p]) => p)).not.toContain(
    '/operating-manual/skills/' + ID,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/password-vault/procedure-suggestions/' + SID + '/settled',
      { revision: 'rev-1', outcome: 'discarded' },
      expect.anything(),
    ),
  );
  expect(vi.mocked(api.post).mock.calls.map(([p]) => p)).not.toContain('/operating-manual/skills');
  await waitFor(() => expect(address()).toBe('?module=password-manager&tab=skills'));
});

it('says when a suggested procedure was already settled', async () => {
  open('', '&procedureSuggestion=' + SID);
  expect(
    await screen.findByText('This suggestion was already published or discarded.'),
  ).toBeDefined();
});
