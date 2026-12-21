/**
 * Procedures in the Agent Hub: read, edit and publish, moved here from
 * To-Do → Skills with the behaviour that list had.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../../../../utils/api/client';
import type { ManualRecord } from '../../../../../shared/operating-manual';
import { PasswordManagerModule } from '../PasswordManagerModule';

vi.mock('../../../../../utils/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const ID = '1421b4e2-0bf4-4b9c-b1ae-74d0500d6e93';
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
    if (path === '/password-vault/connections') return { items: [], aiPaused: false };
    throw new Error('unexpected GET ' + path);
  });
});
afterEach(cleanup);

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}
function open(procedure: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = (
    <>
      <PasswordManagerModule />
      <Search />
    </>
  );
  const router = createMemoryRouter([{ path: '/admin', element: page }], {
    initialEntries: ['/admin?module=password-manager&tab=skills&procedure=' + procedure],
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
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
