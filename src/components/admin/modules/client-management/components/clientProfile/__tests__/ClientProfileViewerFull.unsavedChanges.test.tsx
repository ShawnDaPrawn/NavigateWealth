/**
 * ClientProfileViewerFull — "save before leaving?" is asked only when there is
 * something to save, and one answer is enough.
 *
 * The real `useClientProfile` runs here (the characterization test next door
 * mocks it), because the defects were in how the editor, the registry and the
 * guard pass a section change between them:
 *
 *  - "Discard Changes" discarded and then asked again instead of leaving;
 *  - "Save & Leave" saved and then asked again (a real browser only; jsdom
 *    re-renders before the second check, so the guard's own test pins that).
 *
 * Only the HTTP client is mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within, makeTestQueryClient } from '@/test/utils';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { UnsavedChangesRegistryProvider } from '@/components/shared/unsaved-changes/UnsavedChangesRegistry';

const { mockApiGet, mockApiPost } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPost: vi.fn(),
}));

vi.mock('@/utils/api/client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  api: { get: mockApiGet, post: mockApiPost, put: vi.fn(), delete: vi.fn() },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { ClientProfileViewerFull } from '../ClientProfileViewerFull';

const client = {
  id: 'c-1',
  firstName: 'Test',
  lastName: 'Client',
  email: 'test@example.com',
  preferredName: 'Test',
  createdAt: '2024-01-01T00:00:00Z',
  applicationStatus: 'approved',
  deleted: false,
  suspended: false,
};

let stored: Record<string, unknown>;

function renderViewer() {
  const queryClient = makeTestQueryClient();
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <QueryClientProvider client={queryClient}>
            <UnsavedChangesRegistryProvider>
              <ClientProfileViewerFull clientData={client as never} />
            </UnsavedChangesRegistryProvider>
          </QueryClientProvider>
        ),
      },
    ],
    { initialEntries: ['/?psec=address'] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

/** Opens the Address form; with `line1`, also changes the first address line. */
async function editAddress(line1?: string) {
  const card = await screen.findByRole('region', { name: 'Address' });
  fireEvent.click(within(card).getByRole('button', { name: 'Edit' }));
  const field = await screen.findByLabelText('Address Line 1 *');
  if (line1 === undefined) return;
  fireEvent.change(field, { target: { value: line1 } });
  await screen.findByText('You have unsaved changes');
}

const leaveForEmployment = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Employment' }));
const dialog = () => screen.queryByText('Unsaved Changes');

beforeEach(() => {
  vi.clearAllMocks();
  stored = {
    firstName: 'Test',
    lastName: 'Client',
    email: 'test@example.com',
    // As stored for real clients: text where the editor's type says number.
    netMonthlyIncome: '25000',
    grossMonthlyIncome: 30000,
    residentialAddressLine1: 'Unit 29',
    residentialCity: 'Pretoria',
    residentialProvince: 'Gauteng',
    updatedAt: '2026-01-01T00:00:00Z',
  };
  mockApiGet.mockImplementation(async (path: string) =>
    path.startsWith('profile/personal-info')
      ? { success: true, data: { ...stored } }
      : { policies: [] },
  );
  mockApiPost.mockImplementation(async (_path: string, body: { data: Record<string, unknown> }) => {
    stored = { ...body.data, updatedAt: '2026-01-02T00:00:00Z' };
    return { success: true, data: stored };
  });
});

describe('ClientProfileViewerFull — leaving a section', () => {
  it('does not ask when Edit was opened and nothing was changed', async () => {
    const { router } = renderViewer();
    await editAddress();
    expect(screen.getByRole('region', { name: 'Unsaved changes' }).textContent).toContain(
      'Editing',
    );

    leaveForEmployment();

    await waitFor(() => expect(router.state.location.search).toBe('?psec=employment'));
    expect(dialog()).toBeNull();
  }, 30000);

  it('does not ask when a change was typed and typed back', async () => {
    const { router } = renderViewer();
    await editAddress('Unit 30');
    fireEvent.change(screen.getByLabelText('Address Line 1 *'), { target: { value: 'Unit 29' } });
    await waitFor(() => expect(screen.queryByText('You have unsaved changes')).toBeNull());

    leaveForEmployment();

    await waitFor(() => expect(router.state.location.search).toBe('?psec=employment'));
    expect(dialog()).toBeNull();
  }, 30000);

  it('does not ask after Save changes', async () => {
    const { router } = renderViewer();
    await editAddress('Unit 30');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(mockApiPost).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull(),
    );

    leaveForEmployment();

    await waitFor(() => expect(router.state.location.search).toBe('?psec=employment'));
    expect(dialog()).toBeNull();
  }, 30000);

  it('asks once, and Discard Changes leaves with the change gone', async () => {
    const { router } = renderViewer();
    await editAddress('Unit 30');

    leaveForEmployment();
    fireEvent.click(await screen.findByRole('button', { name: 'Discard Changes' }));

    await waitFor(() => expect(router.state.location.search).toBe('?psec=employment'));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(mockApiPost).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Address' }));
    const card = await screen.findByRole('region', { name: 'Address' });
    expect(within(card).getByText('Unit 29')).toBeTruthy();
  }, 30000);

  it('asks once, and Save & Leave saves once and leaves', async () => {
    const { router } = renderViewer();
    await editAddress('Unit 30');

    leaveForEmployment();
    fireEvent.click(await screen.findByRole('button', { name: /Save & Leave/ }));

    await waitFor(() => expect(router.state.location.search).toBe('?psec=employment'));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(mockApiPost).toHaveBeenCalledTimes(1);
    expect(stored.residentialAddressLine1).toBe('Unit 30');
  }, 30000);
});

describe("ClientProfileViewerFull — a row's Save", () => {
  it('stores the row, and leaving afterwards does not ask', async () => {
    const { router } = renderViewer();
    fireEvent.click(await screen.findByRole('button', { name: 'Health info' }));
    const card = await screen.findByRole('region', { name: 'Health information' });
    fireEvent.click(within(card).getByRole('button', { name: 'Add condition' }));
    fireEvent.change(await screen.findByLabelText(/Name of Condition/), {
      target: { value: 'Hypertension' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mockApiPost).toHaveBeenCalledTimes(1));
    expect(stored.chronicConditions).toEqual([
      expect.objectContaining({ conditionName: 'Hypertension' }),
    ]);
    await waitFor(() => expect(screen.queryByText('You have unsaved changes')).toBeNull());

    leaveForEmployment();

    await waitFor(() => expect(router.state.location.search).toBe('?psec=employment'));
    expect(dialog()).toBeNull();
    expect(mockApiPost).toHaveBeenCalledTimes(1);
  }, 30000);
});
