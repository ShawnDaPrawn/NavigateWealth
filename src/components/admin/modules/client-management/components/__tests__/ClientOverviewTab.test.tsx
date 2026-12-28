/** The Overview tab of a client's file: what it shows, and what it says when a read fails. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ClientOverviewTab } from '@/components/admin/modules/client-management/components/ClientOverviewTab';
import type { Client } from '@/components/admin/modules/client-management/types';

vi.mock('@/shared/fna-intake/hooks/useFnaBatchStatus', () => ({
  useFnaBatchStatus: vi.fn(() => ({
    data: [],
    isLoading: false,
    refetch: vi.fn(),
  })),
}));

// Primary reads succeed (empty): a failed read now shows the error state.
vi.mock('@/shared/api/clientPolicies', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/api/clientPolicies')>();
  return {
    ...actual,
    clientPoliciesQueryOptions: (clientId: string) => ({
      queryKey: ['test-policies', clientId],
      queryFn: async () => {
        if (clientId === 'client-fails') throw new Error('400 Bad Request');
        return [];
      },
    }),
    policySchemasQueryOptions: () => ({ queryKey: ['test-schemas'], queryFn: async () => ({}) }),
  };
});
vi.mock('@/components/admin/modules/client-management/api', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/components/admin/modules/client-management/api')>();
  return {
    ...actual,
    getClientProfileQueryOptions: (clientId: string) => ({
      queryKey: ['test-profile', clientId],
      queryFn: async () => null,
    }),
  };
});

vi.mock('@/utils/auth/profileService', () => ({
  getClientProfileQueryOptions: (clientId: string) => ({
    queryKey: ['client-profile', clientId],
    queryFn: async () => null,
  }),
}));

const mockClient: Client = {
  id: 'client-1',
  firstName: 'Test',
  lastName: 'Client',
  email: 'test@example.com',
  accountStatus: 'approved',
  preferredName: 'Test',
  createdAt: '2024-01-01T00:00:00.000Z',
  applicationStatus: 'approved',
  accountType: 'personal',
  deleted: false,
  suspended: false,
};

function renderOverview(props: Partial<ComponentProps<typeof ClientOverviewTab>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ policies: [], logs: [] }),
  }) as typeof fetch;
  return render(
    <QueryClientProvider client={qc}>
      <ClientOverviewTab client={mockClient} onRegisterActions={vi.fn()} {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

it('shows an error, not zero figures, when the policies read fails', async () => {
  renderOverview({ client: { ...mockClient, id: 'client-fails' } });
  expect(await screen.findByText("Couldn't load the overview")).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Financial position' })).toBeNull();
});

describe('ClientOverviewTab header actions', () => {
  it('hands up Download PDF only once the profile and policies have loaded', async () => {
    const onRegisterActions = vi.fn();
    const view = renderOverview({ onRegisterActions });
    // While loading, nothing that could export an empty report is registered.
    expect(onRegisterActions.mock.calls[0]?.[0] ?? null).toBeNull();
    await waitFor(() =>
      expect(onRegisterActions.mock.calls.at(-1)?.[0]).toEqual(
        expect.objectContaining({ downloadPdf: expect.any(Function) }),
      ),
    );
    // Taken back when the tab closes: the header must not act for another client.
    view.unmount();
    expect(onRegisterActions).toHaveBeenLastCalledWith(null);
  });
});

describe('ClientOverviewTab on the client record page', () => {
  it('leads with the position, then the work column beside the client rail', async () => {
    const onOpenTab = vi.fn();
    renderOverview({ onOpenTab });

    // One card for where the client stands: net worth, portfolio, premiums
    // and the health score with the indicators it is made of.
    const position = await screen.findByRole('region', { name: 'Financial position' });
    for (const label of ['Net worth', 'Portfolio value', 'Monthly premiums', 'Financial health']) {
      expect(within(position).getByText(label)).toBeTruthy();
    }
    // An empty record says so rather than showing R 0 as a net worth.
    expect(within(position).getByText('No assets or debt recorded')).toBeTruthy();
    expect(within(position).getByRole('button', { name: 'Save snapshot' })).toBeTruthy();
    const indicators = within(position).getByRole('list', { name: 'Health indicators' });
    for (const label of ['Debt to income', 'Emergency fund', 'Retirement progress']) {
      expect(within(indicators).getByText(label)).toBeTruthy();
    }
    // Shown once: nothing further down repeats the key figures.
    expect(screen.getAllByText('Monthly premiums')).toHaveLength(1);

    // The six needs analyses not started are one line of areas, not six rows.
    const attention = screen.getByRole('region', { name: 'Needs attention' });
    expect(within(attention).getByText('No needs analyses yet')).toBeTruthy();
    const areas = within(attention).getByRole('list', { name: 'Areas without a needs analysis' });
    expect(within(areas).getAllByRole('listitem')).toHaveLength(6);
    expect(within(attention).queryByText(/^Start a /)).toBeNull();

    // "The plan": with nothing published, every need is a tile of what is in
    // place, and no recommendation is invented.
    const plan = screen.getByRole('region', { name: 'The plan' });
    expect(
      within(plan).getByText('Nothing measured yet: no needs analysis is published'),
    ).toBeTruthy();
    const unmeasured = within(plan).getByRole('list', { name: 'Needs not measured yet' });
    expect(within(unmeasured).getAllByRole('listitem')).toHaveLength(9);
    const life = within(unmeasured).getByRole('listitem', { name: 'Life cover' });
    expect(within(life).getByText('Risk, not started')).toBeTruthy();
    expect(within(plan).queryByText('—')).toBeNull();
    fireEvent.click(within(plan).getByRole('button', { name: 'Open policy details' }));
    expect(onOpenTab).toHaveBeenCalledWith('policies');

    const portfolio = screen.getByRole('region', { name: 'Portfolio' });
    expect(within(portfolio).getByText('No policies on record')).toBeTruthy();

    // The rail: who the client is, their balance sheet, family, papers and
    // activity.
    const rail = screen.getByRole('complementary', { name: 'Client record' });
    const client = within(rail).getByRole('region', { name: 'Client' });
    expect(within(client).getByText('Risk profile')).toBeTruthy();
    fireEvent.click(within(client).getByRole('button', { name: 'Open personal details' }));
    expect(onOpenTab).toHaveBeenCalledWith('personal');
    const balance = within(rail).getByRole('region', { name: 'Balance sheet' });
    expect(within(balance).getByText('No assets recorded.')).toBeTruthy();
    expect(within(rail).getByRole('region', { name: 'Family' })).toBeTruthy();
    // Identity papers by name; the needs analyses only counted, since the
    // attention card names them; every document behind one button.
    const docs = within(rail).getByRole('region', { name: 'Documents' });
    expect(within(docs).getByText('Needs analyses')).toBeTruthy();
    expect(within(docs).queryByText('Risk Planning FNA')).toBeNull();
    fireEvent.click(within(docs).getByRole('button', { name: 'Show every document' }));
    expect(within(docs).getByText('Risk Planning FNA')).toBeTruthy();
    expect(within(rail).getByRole('region', { name: 'Recent activity' })).toBeTruthy();

    // The charts and the needs analyses are one click away, closed.
    expect(screen.getByRole('button', { name: /^Charts/ }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(screen.getByRole('button', { name: /^Needs analyses/ })).toBeTruthy();
  });
});
