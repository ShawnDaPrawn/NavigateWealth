/**
 * A policy category page holds its policies and its FNAs together.
 *
 * The FNAs used to sit behind an "All FNAs" button on a page of their own,
 * next to a "History" button that in fact showed archived policies. Pinned
 * here: the FNA list is on the category page under the policies, neither
 * button is back, "Active / Archived" switches which policies load, and the
 * overview's "Add policy" opens the form at once.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';

const mockGet = vi.fn();
vi.mock('@/utils/api', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

const FNAS = [{ id: 'f1', status: 'published', version: 1, createdAt: '2026-06-02T09:00:00Z' }];
vi.mock('../fna-config', () => ({
  hasFNASupport: (id: string) => id === 'risk-planning',
  getFNAConfig: (id: string) =>
    id === 'risk-planning'
      ? {
          type: 'risk',
          name: 'Risk Planning FNA',
          listForClient: async () => FNAS,
          getLatestPublished: async () => FNAS[0],
          Wizard: () => null,
          ResultsView: () => null,
        }
      : null,
}));
vi.mock('../PolicyFormDialog', () => ({
  PolicyFormDialog: () => <div data-testid="policy-form">policy form</div>,
}));

import { PolicyCategoryTab } from '../PolicyCategoryTab';
import { Shield } from 'lucide-react';

beforeEach(() => {
  mockGet.mockReset();
  mockGet.mockImplementation((url: string) => {
    if (url.startsWith('/integrations/schemas')) return Promise.resolve({ fields: [] });
    if (url.startsWith('/integrations/policies')) {
      return Promise.resolve({
        policies: url.includes('includeArchived=true')
          ? []
          : [{ id: 'p1', categoryId: 'risk_planning', providerName: 'Acme Life', data: {} }],
      });
    }
    return Promise.resolve({});
  });
});

function renderTab(props: Partial<React.ComponentProps<typeof PolicyCategoryTab>> = {}) {
  return renderWithQueryClient(
    <PolicyCategoryTab
      categorySubtabId="risk-planning"
      categoryName="Risk planning"
      icon={Shield}
      iconColor=""
      description="Life cover"
      clientId="client-1"
      clientDisplayName="Thandi Nkosi"
      {...props}
    />,
  );
}

describe('PolicyCategoryTab layout', () => {
  it('shows the policies and the FNA list on one page, without "All FNAs" or "History"', async () => {
    renderTab();
    const policies = await screen.findByRole('region', { name: 'Policies' });
    expect(await within(policies).findByText('Acme Life')).toBeTruthy();
    const fnas = await screen.findByRole('region', { name: 'Risk planning FNAs' });
    expect(within(fnas).getByRole('button', { name: 'Run new FNA' })).toBeTruthy();
    expect(await within(fnas).findByRole('button', { name: 'View FNA version 1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /All FNAs/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /History/ })).toBeNull();
    // One violet action on the page.
    expect(document.querySelectorAll('.ds-btn-primary')).toHaveLength(1);
  });

  it('switches to the archived policies', async () => {
    renderTab();
    await screen.findByText('Acme Life');
    fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
    await waitFor(() =>
      expect(mockGet).toHaveBeenCalledWith(expect.stringContaining('includeArchived=true')),
    );
    expect(await screen.findByText('No archived policies')).toBeTruthy();
  });

  it('opens on the add-policy form when the overview asked for it', async () => {
    renderTab({ openAddPolicyOnMount: true });
    expect(await screen.findByTestId('policy-form')).toBeTruthy();
  });
});
