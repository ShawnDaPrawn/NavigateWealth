/**
 * ClientOverviewTab — Adviser-Mode Characterization Test (Phase 4)
 * ================================================================
 *
 * Locks adviser-mode rendering for the 2,944-line ClientOverviewTab before the
 * Phase 6 decomposition. Covers the Risk pillar card (absent from the
 * client-mode characterization batch) and the full five-pillar set.
 *
 * PillarCard renders `pillar.title`; derivePillars assigns:
 *   'Risk' | 'Medical Aid' | 'Retirement' | 'Investments' | 'Estate'
 * Mock setup mirrors ClientOverviewTab.clientMode.test.tsx exactly.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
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

function renderAdviser() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ policies: [], logs: [] }),
  }) as typeof fetch;

  return render(
    <QueryClientProvider client={qc}>
      <ClientOverviewTab client={mockClient} mode="adviser" />
    </QueryClientProvider>,
  );
}

describe('ClientOverviewTab adviser mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders without throwing and shows the Portfolio summary card header', async () => {
    renderAdviser();
    await waitFor(() => {
      expect(screen.getAllByText('Portfolio summary').length).toBeGreaterThan(0);
    });
  });

  it('shows the Financial Reviews intake section', async () => {
    renderAdviser();
    await waitFor(() => {
      expect(screen.getByText('Financial reviews')).toBeTruthy();
    });
  });

  it('renders all five pillar cards including the Risk pillar', async () => {
    renderAdviser();
    // derivePillars title values: 'Risk', 'Medical Aid', 'Retirement',
    // 'Investments', 'Estate'. The client-mode batch only checked the last four.
    await waitFor(() => {
      expect(screen.getAllByText('Risk').length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText('Medical Aid').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Retirement').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Investments').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Estate').length).toBeGreaterThan(0);
  });

  it('does not show the client welcome greeting in adviser mode', async () => {
    renderAdviser();
    await waitFor(() => {
      expect(screen.getAllByText('Financial reviews').length).toBeGreaterThan(0);
    });
    expect(screen.queryAllByText(/welcome back/i).length).toBe(0);
  });

  it('hides client-only accordion labels in adviser mode', async () => {
    renderAdviser();
    await waitFor(() => {
      expect(screen.getAllByText('Portfolio summary').length).toBeGreaterThan(0);
    });
    expect(screen.queryAllByText('My Policies').length).toBe(0);
    expect(screen.queryAllByText('My Net Worth').length).toBe(0);
  });

  it('shows an error, not zero figures, when the policies read fails', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ClientOverviewTab client={{ ...mockClient, id: 'client-fails' }} mode="adviser" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Couldn't load the overview")).toBeTruthy();
    expect(screen.queryByText('Portfolio summary')).toBeNull();
  });
});

describe('ClientOverviewTab header actions', () => {
  it('hands up Download PDF only once the profile and policies have loaded', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ policies: [], logs: [] }),
    }) as typeof fetch;
    const onRegisterActions = vi.fn();
    render(
      <QueryClientProvider client={qc}>
        <ClientOverviewTab
          client={mockClient}
          mode="adviser"
          onRegisterActions={onRegisterActions}
        />
      </QueryClientProvider>,
    );
    // While loading, nothing that could export an empty report is registered.
    expect(onRegisterActions.mock.calls[0]?.[0] ?? null).toBeNull();
    await waitFor(() =>
      expect(onRegisterActions.mock.calls.at(-1)?.[0]).toEqual(
        expect.objectContaining({ downloadPdf: expect.any(Function) }),
      ),
    );
  });
});

describe('ClientOverviewTab on the client record page', () => {
  it('leads with the key figures, then "What needs doing" beside "At a glance"', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ policies: [], logs: [] }),
    }) as typeof fetch;
    const onOpenTab = vi.fn();
    render(
      <QueryClientProvider client={qc}>
        <ClientOverviewTab
          client={mockClient}
          mode="adviser"
          onRegisterActions={vi.fn()}
          onOpenTab={onOpenTab}
        />
      </QueryClientProvider>,
    );
    const figures = await screen.findByRole('region', { name: 'Key figures' });
    for (const label of [
      'Net worth',
      'Portfolio value',
      'Monthly premiums',
      'Premiums / income',
      'Financial health',
    ]) {
      expect(within(figures).getByText(label)).toBeTruthy();
    }
    // Shown once: the detail cards below do not repeat the key figures.
    expect(screen.getAllByText('Monthly premiums')).toHaveLength(1);
    expect(screen.getAllByText('Premiums / income')).toHaveLength(1);
    // An empty record says so rather than showing R 0 as a net worth.
    expect(within(figures).getByText('No assets or debt recorded')).toBeTruthy();

    expect(screen.getByRole('region', { name: 'What needs doing' })).toBeTruthy();
    const glance = screen.getByRole('region', { name: 'At a glance' });
    expect(within(glance).getByText('Risk profile')).toBeTruthy();
    fireEvent.click(within(glance).getByRole('button', { name: 'Open personal details' }));
    expect(onOpenTab).toHaveBeenCalledWith('personal');

    // The separate "Financial health" card is gone: the score is a key figure
    // and the pillar tiles carry each area's score.
    expect(screen.queryByRole('region', { name: 'Financial health' })).toBeNull();

    // "The plan" replaces the pillar tiles: one row per need, and with no
    // analysis published nothing is recommended.
    const plan = screen.getByRole('region', { name: 'The plan' });
    const lifeRow = within(plan).getByRole('row', { name: /^Life cover/ });
    expect(within(lifeRow).getByText('No analysis')).toBeTruthy();
    expect(within(lifeRow).getByText('Risk, not started')).toBeTruthy();
    expect(within(plan).getAllByRole('row')).toHaveLength(10);
    fireEvent.click(within(plan).getByRole('button', { name: 'Open policy details' }));
    expect(onOpenTab).toHaveBeenCalledWith('policies');

    // Below the plan, the design board's cards, all open: no row to click.
    const portfolio = screen.getByRole('region', { name: 'Portfolio summary' });
    expect(within(portfolio).getByText('No policies on record')).toBeTruthy();
    const netWorth = screen.getByRole('region', { name: 'Net worth' });
    expect(within(netWorth).getByRole('button', { name: 'Save snapshot' })).toBeTruthy();
    expect(within(netWorth).getByText('No assets recorded.')).toBeTruthy();
    const health = screen.getByRole('region', { name: 'Health indicators' });
    for (const label of ['Debt to income', 'Emergency fund', 'Retirement progress']) {
      expect(within(health).getByText(label)).toBeTruthy();
    }
    expect(screen.getByRole('region', { name: 'Dependants and family' })).toBeTruthy();
    // Identity and income papers first; the rest behind "Show all".
    const docs = screen.getByRole('region', { name: 'Documents and compliance' });
    expect(within(docs).queryByText('Risk Planning FNA')).toBeNull();
    fireEvent.click(within(docs).getByRole('button', { name: /^Show all/ }));
    expect(within(docs).getByText('Risk Planning FNA')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Recent activity' })).toBeTruthy();
    // The old panels are not repeated under the cards; the charts and the
    // needs analyses stay one click away, closed.
    expect(screen.queryByText('Health indicators & charts')).toBeNull();
    expect(screen.queryByText('Net worth & balance sheet')).toBeNull();
    expect(screen.getByRole('button', { name: /^Charts/ }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(screen.getByRole('button', { name: /^Needs analyses/ })).toBeTruthy();
  });
});
