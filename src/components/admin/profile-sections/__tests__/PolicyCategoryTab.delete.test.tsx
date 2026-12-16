/**
 * Deleting a policy that the server refuses.
 *
 * The server keeps a policy when Storage will not remove its PDF, and answers
 * with a message saying so. The tab showed that message in a second toast and
 * left its "Deleting policy..." toast spinning: the failure now replaces it.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { MemoryRouter } from 'react-router';
import { Shield } from 'lucide-react';

const mockGet = vi.fn();
const mockDelete = vi.fn();
vi.mock('@/utils/api', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: vi.fn(),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));
const toast = vi.hoisted(() => ({
  loading: vi.fn(() => 'toast-1'),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('../fna-config', () => ({ hasFNASupport: () => false, getFNAConfig: () => null }));
vi.mock('../PolicyFormDialog', () => ({ PolicyFormDialog: () => null }));

import { PolicyCategoryTab } from '../PolicyCategoryTab';

const REFUSED =
  "The policy's document could not be removed from storage, so the policy was not deleted. Please try again.";

beforeEach(() => {
  vi.clearAllMocks();
  mockGet.mockImplementation((url: string) => {
    if (url.startsWith('/integrations/schemas')) return Promise.resolve({ fields: [] });
    if (url.startsWith('/integrations/policies')) {
      return Promise.resolve({
        policies: [{ id: 'p1', categoryId: 'risk_planning', providerName: 'Acme Life', data: {} }],
      });
    }
    return Promise.resolve({});
  });
});

async function deletePolicy() {
  renderWithQueryClient(
    <MemoryRouter initialEntries={['/?pcat=risk-planning']}>
      <PolicyCategoryTab
        categorySubtabId="risk-planning"
        categoryName="Risk planning"
        icon={Shield}
        iconColor=""
        description="Life cover"
        clientId="client-1"
        clientDisplayName="Thandi Nkosi"
        policyCount={1}
      />
    </MemoryRouter>,
  );
  const more = await screen.findByRole('button', { name: 'More policy actions' });
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete permanently' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Delete Policy' }));
}

describe('PolicyCategoryTab — delete', () => {
  it('replaces the "Deleting policy..." toast with the reason when the server refuses', async () => {
    mockDelete.mockRejectedValueOnce(new Error(REFUSED));
    await deletePolicy();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(REFUSED, { id: 'toast-1' }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('replaces it with the success toast when the policy is deleted', async () => {
    mockDelete.mockResolvedValueOnce({ success: true });
    await deletePolicy();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Policy deleted successfully', { id: 'toast-1' }),
    );
    expect(mockDelete).toHaveBeenCalledWith('/integrations/policies?id=p1&clientId=client-1');
  });
});
