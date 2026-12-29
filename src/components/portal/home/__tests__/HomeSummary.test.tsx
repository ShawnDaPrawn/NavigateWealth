/**
 * The client's Home: the client's version of the adviser's Overview. What it
 * says in each plan state, what leads "What's next", and that it keeps to a
 * phone screen.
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
const names = vi.hoisted(() => ({ onRecord: true }));
const adviser = vi.hoisted(() => ({
  person: { name: 'Shawn Francisco', email: '', phone: '', fspReference: '', assigned: true },
  practice: { name: 'Navigate Wealth', email: '', phone: '', fspReference: '', assigned: false },
  given: true,
}));
vi.mock('../../../pages/portfolio/hooks', () => ({
  usePortfolioSummary: () => ({
    data: {
      clientData: names.onRecord ? { firstName: 'Thandi', lastName: 'Mokoena' } : {},
      productHoldings: [],
      adviserDetails: adviser.given ? adviser.person : adviser.practice,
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
// Policy schemas only label policy fields; the client's portfolio here is empty.
vi.mock('@/shared/api/clientPolicies', async (importActual) => ({
  ...(await importActual<typeof import('@/shared/api/clientPolicies')>()),
  policySchemasQueryOptions: () => ({ queryKey: ['schemas'], queryFn: async () => ({}) }),
}));
vi.mock('../../../modals/ConsultationModal', () => ({ ConsultationModal: () => null }));
const pdf = vi.hoisted(() => ({ save: vi.fn(), build: vi.fn() }));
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
    allPolicies: [],
    grossMonthly: 0,
    premiumToIncomeRatio: 0,
    healthScore: 41,
    kpiValues: [],
    actionItems: [
      ...[...AREAS, 'tax']
        .filter((key) => !published.includes(key))
        .map((key) => ({
          id: `fna-missing-${key}`,
          priority: 'recommended',
          category: 'fna',
          title: `Start your ${key} review`,
          detail: '',
          icon: () => null,
        })),
      ...(published.includes('risk')
        ? [
            {
              id: 'gap-life-cover',
              priority: 'urgent',
              category: 'coverage',
              title: 'Life Cover shortfall',
              detail: '',
              icon: () => null,
            },
          ]
        : []),
    ],
  } as unknown as ClientOverviewData;
}

function renderHome(published: string[], firstName = 'Thandi', shown = overview(published)) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <HomeSummary
          overview={shown}
          clientId="c1"
          firstName={firstName}
          email="Thandi@Example.com"
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  names.onRecord = true;
  vi.useFakeTimers({ now: new Date('2026-12-16T08:00:00'), toFake: ['Date'] });
});

const NBSP = /\u00a0/g;
const text = (el: Element) => (el.textContent ?? '').replace(NBSP, ' ');

describe('HomeSummary', () => {
  it('before any review: what the client holds, nothing measured, and a review to book', () => {
    renderHome([]);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Good morning, Thandi');
    expect(
      screen.getByText(/Shawn has not reviewed your plan yet\. This is what you hold today\./),
    ).toBeTruthy();
    expect(screen.queryByText('Shortfall')).toBeNull();
    const position = screen.getByRole('region', { name: 'Your financial position' });
    expect(text(position)).toContain('R 3 180 000');
    expect(text(position)).toContain('What you own less what you owe');
    const plan = screen.getByRole('region', { name: 'Your plan' });
    expect(plan.textContent).toContain('your adviser has not published a needs analysis');
    expect(screen.getByText('Your plan has not been reviewed yet')).toBeTruthy();
  });

  it('part reviewed: verdicts only on the reviewed areas, in the client’s words', () => {
    renderHome(['risk', 'retirement']);
    expect(screen.getByText(/Shawn has reviewed 2 of your five plan areas\./)).toBeTruthy();
    const plan = screen.getByRole('region', { name: 'Your plan' });
    expect(within(plan).getAllByText('Shortfall').length).toBeGreaterThan(0);
    expect(plan.textContent).toContain('Reviewed 3 Sep 2026');
    expect(plan.textContent).not.toMatch(/FNA|needs analysis published/);
    expect(screen.getByText('Your life cover is short of what your plan recommends')).toBeTruthy();
    // Three of the plan's five areas and tax: a number here would contradict the line above.
    const open = screen.getByText('Still to be reviewed with your adviser').parentElement!;
    expect(open.textContent).not.toMatch(/\d/);
    expect(within(open).getAllByRole('listitem')).toHaveLength(4);
  });

  it('puts a signature still waiting for this client first in What’s next, as a link to sign', () => {
    renderHome([]);
    const next = screen.getByRole('region', { name: /What’s next/ });
    expect(within(next).getByText('Allan Gray debit order form')).toBeTruthy();
    expect(within(next).getByText(/To sign/)).toBeTruthy();
    expect(screen.queryByText('Old form')).toBeNull();
    // Codex review on #795: signed by the client, still waiting on someone else.
    expect(screen.queryByText('Joint record of advice')).toBeNull();
    // Codex review on #795: the history page is read-only, so the action opens /sign.
    expect(
      within(next)
        .getByRole('link', { name: /Review and sign/ })
        .getAttribute('href'),
    ).toBe('/sign?token=tok-thandi-e1');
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

  // Found reading a downloaded report: "Prepared for there only".
  it('speaks of the team, not of somebody called Navigate, when nobody is assigned', async () => {
    adviser.given = false;
    try {
      renderHome([]);
      expect(screen.getByText(/^Your adviser has not reviewed your plan yet/)).toBeTruthy();
      expect(screen.getByText('The Navigate Wealth team')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Download my report' }));
      await waitFor(() =>
        expect(pdf.build).toHaveBeenCalledWith(expect.objectContaining({ adviser: undefined })),
      );
    } finally {
      adviser.given = true;
    }
  });

  it('makes the report for the email address when no name is on record', async () => {
    names.onRecord = false;
    renderHome(['risk'], '');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Good morning, there');
    fireEvent.click(screen.getByRole('button', { name: 'Download my report' }));
    await waitFor(() =>
      expect(pdf.build).toHaveBeenLastCalledWith(
        expect.objectContaining({ clientName: 'Thandi@Example.com' }),
      ),
    );
  });

  it('says the report cannot be made yet when one needs analysis could not be loaded', () => {
    const loaded = overview(['risk']);
    const fnaStatuses = loaded.fnaStatuses.map((f) =>
      f.key === 'tax' ? { ...f, status: 'error' as const } : f,
    );
    renderHome(['risk'], 'Thandi', { ...loaded, fnaStatuses });
    const button = screen.getByRole<HTMLButtonElement>('button', { name: /report|plan/i });
    expect(button.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe(
      'Your plan could not be loaded, so your report cannot be made yet. Try again later.',
    );
  });

  // Found opening Home at 360px: the page scrolled sideways, and buttons and
  // links were 38.5px tall (the root font is 14px, so min-h-11 is not 44px).
  it('keeps to a phone screen: one column, the rail only beside it on a wide screen', () => {
    const { container } = renderHome(['risk']);
    const aside = screen.getByRole('complementary', { name: 'Your adviser and more' });
    const grid = aside.parentElement as HTMLElement;
    expect(grid.className).toContain('xl:grid-cols-[minmax(0,1fr)_340px]');
    expect(grid.className).toMatch(/(^| )grid-cols-1( |$)/);
    expect(container.querySelector('[class*="min-w-0"]')).toBeTruthy();
  });

  it('shows the budget against the 50/30/20 guide, from the profile’s own lines', () => {
    renderHome(['risk']);
    const budget = screen.getByRole('region', { name: 'Your budget each month' });
    expect(budget.textContent).toContain('Needs55% of 50%');
    expect(budget.textContent).toContain('Wants15% of 30%');
    expect(text(budget)).toContain('R 12 000 not yet given a place');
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
