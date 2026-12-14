import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { makeTestQueryClient } from '@/test/utils';
import { SkillsLibrary } from '../SkillsLibrary';
import { manualApi } from '../../api';

vi.mock('../../api', () => ({
  manualApi: { read: vi.fn(), list: vi.fn(), options: vi.fn(), save: vi.fn() },
}));
const skill = {
  id: '1421b4e2-0bf4-4b9c-b1ae-74d0500d6e93',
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
  updatedAt: '',
  serviceId: null,
  agentIds: [],
  vasco: false,
} as const;
function show(canManage: boolean, id = '') {
  const record = { ...skill, steps: [...skill.steps], agentIds: [] };
  vi.mocked(manualApi.list).mockResolvedValue({ canManage, items: [record], more: false });
  vi.mocked(manualApi.read).mockResolvedValue(record);
  vi.mocked(manualApi.options).mockResolvedValue({
    agents: [{ name: 'Desk', id: 'agent', serviceIds: ['ag'] }],
    services: [{ name: 'Other', id: 'other' }],
  });
  const router = createMemoryRouter([{ path: '/', element: <SkillsLibrary /> }], {
    initialEntries: ['/?tab=skills&skill=' + id],
  });
  render(
    <QueryClientProvider client={makeTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it('shows numbered steps and stops without making vault requests for readers', async () => {
  show(false, skill.id);
  expect(await screen.findAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByText(/Dates differ/)).toBeDefined();
  expect(manualApi.options).not.toHaveBeenCalled();
});
it('rejects a non-record URL instead of routing the details call to options', async () => {
  show(false, 'options');
  await screen.findByText('Review statement');
  expect(manualApi.read).not.toHaveBeenCalled();
});
it('drops old assignments on service changes and confirms before publishing', async () => {
  const router = show(true, skill.id);
  fireEvent.click(await screen.findByText('Edit skill'));
  fireEvent.click(await screen.findByLabelText('Desk'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'other' } });
  expect(screen.queryByText('Desk')).toBeNull();
  fireEvent.click(screen.getByLabelText('Share with team Vasco'));
  fireEvent.click(screen.getByText('Approve and publish'));
  expect(manualApi.save).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText('Publish'));
  await waitFor(() => expect(router.state.location.search).toBe('?tab=skills'));
  expect(manualApi.save).toHaveBeenCalledWith(
    expect.objectContaining({
      version: 2,
      state: 'published',
      skill: expect.objectContaining({ serviceId: 'other', agentIds: [], vasco: true }),
    }),
    expect.anything(),
  );
});

it('keeps new drafts private and retains a failed edit for retry', async () => {
  show(true, 'new');
  vi.mocked(manualApi.save).mockRejectedValueOnce(new Error('No connection'));
  fireEvent.change(await screen.findByLabelText(/Skill name/), { target: { value: 'Review' } });
  fireEvent.click(screen.getByText('Save draft'));
  expect(await screen.findByText(/No connection/)).toBeDefined();
  expect(screen.getByDisplayValue('Review')).toBeDefined();
  expect(vi.mocked(manualApi.save).mock.calls[0][0]).toMatchObject({
    id: null,
    version: 0,
    state: 'draft',
    skill: { agentIds: [], vasco: false },
  });
});
