/**
 * A policy category has two views, one at a time: its policies and its FNAs.
 *
 * The FNAs have moved twice. They sat behind an "All FNAs" button on a page of
 * their own, next to a "History" button that in fact showed archived policies;
 * then under the policies, where a long policy list pushed them out of sight
 * (owner, 2026-12-12: "the FNA can not be under the policies"). Pinned here:
 * a "Policies | FNAs" switch in the category header, in the address as
 * ?pview=; the header's one primary action follows the open view; neither old
 * button is back; "Active / Archived" switches which policies load; and the
 * overview's "Add policy" opens the form at once.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import { MemoryRouter, useLocation } from 'react-router';

const mockGet = vi.fn();
vi.mock('@/utils/api', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

const FNAS = [{ id: 'f1', status: 'published', version: 1, createdAt: '2026-06-02T09:00:00Z' }];
const listForClient = vi.fn(async () => FNAS);
const publishFNA = vi.fn(async () => ({}));
const unpublishFNA = vi.fn(async () => ({}));
vi.mock('../fna-config', () => ({
  hasFNASupport: (id: string) => id === 'risk-planning',
  getFNAConfig: (id: string) =>
    id === 'risk-planning'
      ? {
          type: 'risk',
          name: 'Risk Planning FNA',
          listForClient: () => listForClient(),
          getById: async () => ({ ...FNAS[0], calculations: {} }),
          publishFNA: (...args: []) => publishFNA(...args),
          unpublishFNA: (...args: []) => unpublishFNA(...args),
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
  listForClient.mockClear();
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

function Location() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderTab(
  props: Partial<React.ComponentProps<typeof PolicyCategoryTab>> = {},
  url = '/?pcat=risk-planning',
) {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[url]}>
      <PolicyCategoryTab
        categorySubtabId="risk-planning"
        categoryName="Risk planning"
        icon={Shield}
        iconColor=""
        description="Life cover"
        clientId="client-1"
        clientDisplayName="Thandi Nkosi"
        policyCount={1}
        {...props}
      />
      <Location />
    </MemoryRouter>,
  );
}

const fnaRegion = () => screen.queryByRole('region', { name: 'Risk planning FNAs' });
const policiesRegion = () => screen.queryByRole('region', { name: 'Policies' });

describe('PolicyCategoryTab layout', () => {
  it('opens on the policies, with the FNAs one switch away and not underneath', async () => {
    renderTab();
    const policies = await screen.findByRole('region', { name: 'Policies' });
    expect(await within(policies).findByText('Acme Life')).toBeTruthy();
    expect(fnaRegion()).toBeNull();
    const views = screen.getByRole('group', { name: 'Risk planning view' });
    expect(within(views).getByRole('button', { name: 'Policies 1' })).toBeTruthy();
    // The FNA count is there before the view is opened.
    expect(await within(views).findByRole('button', { name: 'FNAs 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add policy' }).className).toContain(
      'ds-btn-primary',
    );
    expect(screen.queryByRole('button', { name: /All FNAs/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /History/ })).toBeNull();
    // One violet action on the page.
    expect(document.querySelectorAll('.ds-btn-primary')).toHaveLength(1);
  });

  it('switches to the FNAs: the list, "Run new FNA" as the primary action, ?pview= in the address', async () => {
    renderTab();
    await screen.findByText('Acme Life');
    fireEvent.click(await screen.findByRole('button', { name: 'FNAs 1' }));
    const fnas = await screen.findByRole('region', { name: 'Risk planning FNAs' });
    expect(within(fnas).getByRole('button', { name: 'View FNA version 1' })).toBeTruthy();
    expect(policiesRegion()).toBeNull();
    expect(screen.getByTestId('search').textContent).toBe('?pcat=risk-planning&pview=fnas');
    expect(screen.getByRole('button', { name: 'Run new FNA' }).className).toContain(
      'ds-btn-primary',
    );
    expect(screen.queryByRole('button', { name: 'Add policy' })).toBeNull();
    expect(document.querySelectorAll('.ds-btn-primary')).toHaveLength(1);
    // Back to the policies: the address is short again and nothing reloads.
    fireEvent.click(screen.getByRole('button', { name: 'Policies 1' }));
    expect(policiesRegion()).toBeTruthy();
    expect(screen.getByTestId('search').textContent).toBe('?pcat=risk-planning');
    expect(listForClient).toHaveBeenCalledTimes(1);
  });

  it('opens on the FNAs when the address says so', async () => {
    renderTab({}, '/?pcat=risk-planning&pview=fnas');
    expect(await screen.findByRole('region', { name: 'Risk planning FNAs' })).toBeTruthy();
    expect(policiesRegion()).toBeNull();
  });

  it('opens on the FNAs when a publish or the overview sends the adviser there', async () => {
    renderTab({ openFNAListOnMount: true, highlightFnaId: 'f1' });
    const fnas = await screen.findByRole('region', { name: 'Risk planning FNAs' });
    expect(await within(fnas).findByText('Just published')).toBeTruthy();
    expect(screen.getByTestId('search').textContent).toBe('?pcat=risk-planning&pview=fnas');
  });

  it('takes an FNA back and publishes it again from its page, and the list follows', async () => {
    const settle = async (action: string) => {
      fireEvent.click(await screen.findByRole('button', { name: action }));
      const asked = await screen.findByRole('alertdialog', {
        name: `${action} Risk Planning FNA?`,
      });
      fireEvent.click(within(asked).getByRole('button', { name: action }));
    };
    renderTab({}, '/?pcat=risk-planning&pview=fnas');
    fireEvent.click(await screen.findByRole('button', { name: 'View FNA version 1' }));

    await settle('Unpublish');
    await waitFor(() => expect(unpublishFNA).toHaveBeenCalledWith('f1', 'client-1'));
    await settle('Publish');
    await waitFor(() => expect(publishFNA).toHaveBeenCalledWith('f1', 'client-1'));

    const asked = listForClient.mock.calls.length;
    fireEvent.click(await screen.findByRole('button', { name: 'Risk planning FNAs' }));
    expect(await screen.findByRole('region', { name: 'Risk planning FNAs' })).toBeTruthy();
    await waitFor(() => expect(listForClient.mock.calls.length).toBeGreaterThan(asked));
  });

  it('has no switch in a category without an FNA, whatever the address says', async () => {
    renderTab(
      { categorySubtabId: 'employee-benefits', categoryName: 'Employee benefits' },
      '/?pcat=employee-benefits&pview=fnas',
    );
    expect(await screen.findByRole('region', { name: 'Policies' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: /view$/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add policy' })).toBeTruthy();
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
