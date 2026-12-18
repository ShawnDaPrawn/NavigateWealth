/**
 * The client's Home summary: what it says in each plan state, and that it
 * keeps to a phone screen.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ClientOverviewData } from '../../../admin/modules/client-management';

vi.mock('../../../pages/productsServices/changeRequestApi', async (importActual) => ({
  ...(await importActual<typeof import('../../../pages/productsServices/changeRequestApi')>()),
  listChangeRequests: vi.fn(async () => []),
}));
vi.mock('../../../admin/modules/esign/hooks', () => ({
  useClientEnvelopes: () => ({
    data: [
      {
        id: 'e1',
        title: 'Allan Gray debit order form',
        status: 'sent',
        created_at: '2026-12-14',
        signers: [{ email: 'thandi@example.com', status: 'sent', access_token: 'tok-thandi-e1' }],
      },
      { id: 'e2', title: 'Old form', status: 'completed', created_at: '2026-01-01' },
      // Thandi has signed; only her spouse has not.
      {
        id: 'e3',
        title: 'Joint record of advice',
        status: 'partially_signed',
        created_at: '2026-12-10',
        signers: [
          { client_id: 'c1', email: 'other@example.com', status: 'signed' },
          { email: 'sipho@example.com', status: 'sent' },
        ],
      },
    ],
  }),
}));
vi.mock('../../../pages/portfolio/hooks', () => ({
  usePortfolioSummary: () => ({
    data: {
      clientData: { firstName: 'Thandi', lastName: 'Mokoena' },
      productHoldings: [],
      adviserDetails: { name: 'Shawn Francisco', email: '', phone: '', fspReference: '' },
      recentDocuments: [
        {
          id: 'd1',
          documentType: 'Record of advice',
          category: '',
          uploaded: true,
          uploadDate: '2026-09-08',
          downloadUrl: null,
        },
      ],
    },
  }),
}));
vi.mock('../../../modals/ConsultationModal', () => ({ ConsultationModal: () => null }));
const pdf = vi.hoisted(() => ({ save: vi.fn(), build: vi.fn() }));
const fnaQuery = vi.hoisted(() => ({ isError: false }));
vi.mock('@/shared/fna-intake/hooks/useFnaBatchStatus', () => ({
  useFnaBatchStatus: () => fnaQuery,
}));
vi.mock('../../report/reportPdf', () => ({
  buildReportPdf: async (report: unknown) => {
    pdf.build(report);
    return { save: pdf.save };
  },
}));

import { HomeSummary } from '../HomeSummary';

const AREAS = ['risk', 'medical', 'retirement', 'investment', 'estate'];

function overview(published: string[]): ClientOverviewData {
  const pillar = (id: string, policyCount: number, monthlyPremium: number, primaryValue = '') => ({
    id,
    policyCount,
    monthlyPremium,
    primaryValue,
  });
  return {
    fnaStatuses: [...AREAS, 'tax'].map((key) => ({
      key,
      status: published.includes(key) ? 'published' : 'not_started',
      publishedAt: '2026-09-03T10:00:00Z',
    })),
    gapAnalysis: [{ label: 'Life Cover', status: 'gap' }],
    fnaResultsMap: {
      risk: { finalNeeds: [{ riskType: 'life', grossNeed: 6_000_000 }] },
      retirement: { results: { projectedCapital: 8_400_000, requiredCapital: 11_200_000 } },
    },
    policiesByCategory: { risk: [{ id: 'r1', data: { risk_life_cover: 4_200_000 } }] },
    pillars: [
      pillar('risk-planning', 2, 2150),
      pillar('medical-aid', 1, 5430, 'Classic Saver'),
      pillar('retirement', 2, 1500),
      pillar('investment', 2, 400),
      pillar('estate', 0, 0),
    ],
    retirementCurrentValue: 1_670_000,
    investmentCurrentValue: 640_000,
    profile: {
      familyMembers: [],
      netIncome: 40_000,
      budgetExpenses: [
        { id: 'b1', description: 'Rent', amount: 22_000, category: 'needs' },
        { id: 'b2', description: 'Eating out', amount: 6_000, category: 'wants' },
      ],
    },
    netWorth: 3_180_000,
    totalAssets: 4_820_000,
    totalLiabilities: 1_640_000,
    totalAllPremiums: 9480,
  } as unknown as ClientOverviewData;
}

function renderHome(published: string[]) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <HomeSummary
          overview={overview(published)}
          clientId="c1"
          firstName="Thandi"
          email="Thandi@Example.com"
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  fnaQuery.isError = false;
  vi.useFakeTimers({ now: new Date('2026-12-16T08:00:00'), toFake: ['Date'] });
});

describe('HomeSummary', () => {
  it('before any review: facts only, and the summary says so', () => {
    renderHome([]);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Good morning, Thandi');
    expect(
      screen.getByText(/Shawn has not reviewed your plan yet\. This is what you hold today\./),
    ).toBeTruthy();
    expect(screen.queryByText('Shortfall')).toBeNull();
    expect(screen.queryByText('On track')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Retirement savings' })).toBeTruthy();
  });

  it('part reviewed: verdicts only on the reviewed areas', () => {
    renderHome(['risk', 'retirement']);
    expect(screen.getByText(/Shawn has reviewed 2 of your five plan areas\./)).toBeTruthy();
    expect(screen.getAllByText('Shortfall').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: 'Retirement outlook' })).toBeTruthy();
    expect(screen.getByText('R3,180,000')).toBeTruthy();
  });

  it('lists only signatures still waiting for this client, linked to their own signing page', () => {
    renderHome([]);
    expect(screen.getByText('Allan Gray debit order form')).toBeTruthy();
    expect(screen.queryByText('Old form')).toBeNull();
    // Codex review on #795: signed by the client, still waiting on someone else.
    expect(screen.queryByText('Joint record of advice')).toBeNull();
    // Codex review on #795: the history page is read-only, so the action opens /sign.
    expect(screen.getByRole('link', { name: /Review and sign/ }).getAttribute('href')).toBe(
      '/sign?token=tok-thandi-e1',
    );
  });

  it('downloads the report as at the moment it is asked for, in the client’s full name', async () => {
    renderHome(['risk', 'retirement']);
    fireEvent.click(screen.getByRole('button', { name: 'Download my report' }));
    await waitFor(() =>
      expect(pdf.save).toHaveBeenCalledWith(
        'Navigate Wealth - Financial plan report 2026-12-16.pdf',
      ),
    );
    expect(pdf.build).toHaveBeenCalledWith(
      expect.objectContaining({
        clientName: 'Thandi Mokoena',
        adviser: 'Shawn Francisco',
        asAt: '16 Dec 2026, 08:00',
      }),
    );
  });

  // Found opening Home at 360px: the page scrolled sideways, and buttons and
  // links were 38.5px tall (the root font is 14px, so min-h-11 is not 44px).
  it('says the report cannot be made yet when the needs analyses could not be loaded', () => {
    fnaQuery.isError = true;
    renderHome(['risk']);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: /report|plan/i });
    expect(button.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe(
      'Your plan could not be loaded, so your report cannot be made yet. Try again later.',
    );
  });

  it('keeps to a phone screen: one shrinkable column', () => {
    const { container } = renderHome(['risk']);
    const grid = container.querySelector('.grid.gap-5');
    expect(grid?.className).toContain('grid-cols-1');
  });

  it('shows the budget against the 50/30/20 guide, from the profile’s own lines', () => {
    renderHome(['risk']);
    const budget = screen.getByRole('region', { name: 'Your budget each month' });
    expect(budget.textContent).toContain('Needs55% of 50%');
    expect(budget.textContent).toContain('Wants15% of 30%');
    expect(budget.textContent).toContain('R12,000 not yet given a place');
    expect(within(budget).getByRole('link', { name: 'Open budget' }).getAttribute('href')).toBe(
      '/profile?tab=budgeting',
    );
  });

  it('gives every link and button a 44px tap target', () => {
    const { container } = renderHome(['risk']);
    const targets = [...container.querySelectorAll('a, button')];
    expect(targets.length).toBeGreaterThan(5);
    for (const el of targets) {
      expect(el.className, el.textContent ?? '').toContain('min-h-[44px]');
    }
  });
});
