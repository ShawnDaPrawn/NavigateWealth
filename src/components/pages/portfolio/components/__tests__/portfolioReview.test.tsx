import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { PDFPortfolioReport } from '@/components/features/portfolio/PDFPortfolioReport';
import { FinancialPillarCards } from '../PillarCards';
import { InsightsSection as Insights } from '../InsightsSection';
import { RecommendationsSection } from '../RecommendationsSection';
import { BookingModal } from '../BookingModal';
import { DocumentUploadModal } from '../DocumentUploadModal';
import { DocumentsCard } from '../DocumentsCard';
import { ProductHoldingsCard } from '../ProductHoldingsCard';
const latestRisk = vi.hoisted(() => vi.fn().mockResolvedValue(null));
vi.mock('@/components/admin/modules/risk-planning-fna', () => ({
  RiskPlanningFnaAPI: { getLatestPublished: latestRisk },
}));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'client' } }) }));
vi.mock('../../hooks', async (importActual) => ({
  ...(await importActual<typeof import('../../hooks')>()),
  useUploadDocument: () => ({}),
  useBookMeeting: () => ({}),
}));
const pillar = { status: 'not-assessed', statusText: 'Needs review', nextReview: '2027-05-01' };
const overview = {
  retirement: {
    ...pillar,
    currentValue: 0,
    projectedValue: 0,
    monthlyContribution: 0,
    progressToGoal: 0,
  },
  risk: { ...pillar, deathCover: 0, disabilityCover: 0, criticalIllnessCover: 0 },
  investment: {
    ...pillar,
    totalValue: 0,
    monthlyContribution: 0,
    goalsLinked: 0,
    performance: '0%',
  },
  estate: {
    ...pillar,
    willStatus: 'not-drafted',
    trustStatus: 'none',
    nominationStatus: 'none',
    lastUpdated: '2026-10-01',
  },
  medicalAid: {
    ...pillar,
    scheme: 'Example Medical',
    plan: 'Saver',
    monthlyPremium: 0,
    dependants: 0,
  },
  tax: {
    ...pillar,
    returnStatus: 'filed',
    estimatedRefund: 0,
    taxYear: 2026,
    filingDate: '2026-11-01',
  },
};
const policy = {
  id: 'p1',
  category: 'life',
  provider: 'Example Life',
  product: 'Life plan',
  policyNumber: 'P-235',
  value: 20000,
  premium: 150,
  status: 'Active',
};

it('shows the retirement route and expands outstanding assessments including the risk response', async () => {
  render(
    <MemoryRouter>
      <FinancialPillarCards overview={overview} />
      <InsightsSection overview={overview} clientId="client" />
    </MemoryRouter>,
  );
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toContain(
    '/retirement-planning',
  );
  fireEvent.click(await screen.findByText(/Show all 5 insights/));
  for (const title of [
    'No Risk Assessment on File',
    'Medical Aid Not Assessed',
    'Estate Plan Not Assessed',
  ])
    expect(screen.getByText(title)).toBeTruthy();
});

it('groups the active policy and displays the recommendation urgency and action', () => {
  render(
    <>
      <ProductHoldingsCard holdings={[policy]} />
      <RecommendationsSection
        recommendations={[
          {
            id: 'r1',
            type: 'review',
            priority: 'urgent',
            title: 'Review cover',
            description: 'Check benefits',
            dueDate: '2027-01-01',
            action: 'Contact team',
            iconSlug: 'shield',
          },
        ]}
      />
    </>,
  );
  for (const label of ['Life Insurance', 'P-235', 'Review cover', 'urgent', 'Contact team'])
    expect(screen.getByText(label)).toBeTruthy();
});

it('includes populated product tables and tailored advice in the printable report', () => {
  render(
    <PDFPortfolioReport
      clientData={{
        clientId: 'client',
        clientName: 'Ari Kay',
        age: 40,
        email: 'ari@example.test',
        phone: '123',
        adviserName: 'Alex',
        adviserEmail: 'alex@example.test',
        adviserPhone: '456',
        adviserFSP: 'A1',
        portfolioValue: 20000,
        monthlyPremiums: 150,
        cashbackValue: 0,
        cashbackProjected: 0,
        products: { life: [policy], retirement: [], investment: [], medicalAid: [], shortTerm: [] },
        aiInsights: {
          strengths: [],
          opportunities: [],
          recommendations: ['Revisit beneficiaries'],
        },
        reportDate: '2026-05-01',
        nextReviewDate: '2027-05-01',
      }}
    />,
  );
  expect(screen.getByText('P-235')).toBeTruthy();
  expect(screen.queryByText('Retirement Savings')).toBeNull();
  expect(screen.getByText(/Revisit beneficiaries/)).toBeTruthy();
});

it('starts an upload from the vault and infers the title but requires a category', () => {
  const upload = vi.fn();
  const view = render(
    <MemoryRouter>
      <DocumentsCard documents={[]} onUploadClick={upload} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('Upload Document'));
  expect(upload).toHaveBeenCalledOnce();
  view.rerender(<DocumentUploadModal open onOpenChange={vi.fn()} />);
  fireEvent.change(document.querySelector('input[type=file]')!, {
    target: { files: [new File(['data'], 'Annual.report.pdf', { type: 'application/pdf' })] },
  });
  expect(screen.getByDisplayValue('Annual.report')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Upload Document' }).hasAttribute('disabled')).toBe(
    true,
  );
});

it('requires meeting choices even when the client has supplied notes and allows cancellation', () => {
  const close = vi.fn();
  render(<BookingModal open onOpenChange={close} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Review life cover' } });
  expect(screen.getByRole('button', { name: 'Book Meeting' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('Cancel'));
  expect(close).toHaveBeenCalledWith(false);
});

function InsightsSection(props: React.ComponentProps<typeof Insights>) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <Insights {...props} />
    </QueryClientProvider>
  );
}

describe('assessed portfolios', () => {
  const assessed = {
    risk: { ...overview.risk, status: 'adequate' },
    retirement: {
      ...overview.retirement,
      status: 'on-track',
      progressToGoal: 100,
      monthlyContribution: 22000,
    },
    estate: {
      ...overview.estate,
      status: 'complete',
      willStatus: 'signed',
      nominationStatus: 'complete',
    },
    medicalAid: { ...overview.medicalAid, status: 'active' },
    investment: { ...overview.investment, status: 'performing', totalValue: 50000, goalsLinked: 1 },
    tax: { ...overview.tax, status: 'complete' },
  };
  afterEach(() => {
    vi.useRealTimers();
  });

  it('prioritises coverage, retirement, will and filing risks ahead of seasonal reviews and opportunities', async () => {
    vi.setSystemTime(new Date(2026, 9, 15));
    latestRisk.mockResolvedValueOnce({
      finalNeeds: [
        { label: 'Life', riskType: 'life', finalRecommendedCover: 850000 },
        { label: 'Disability', riskType: 'disability', finalRecommendedCover: 200000 },
        { label: 'Income', finalRecommendedCover: 0 },
      ],
    });
    const needsReview = {
      ...assessed,
      retirement: {
        ...assessed.retirement,
        progressToGoal: 20,
        deductionRoom: 24000,
        monthlyContribution: 2000,
      },
      investment: { ...assessed.investment, goalsLinked: 0 },
      estate: {
        ...assessed.estate,
        estimatedEstateDuty: 120000,
        willStatus: 'not-drafted',
        nominationStatus: 'incomplete',
      },
      tax: { ...assessed.tax, returnStatus: 'not-filed', estimatedRefund: 3600 },
    };
    const insights = (
      <InsightsSection overview={needsReview} clientId="review" totalWealthValue={4000000} />
    );
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={insights} />
          <Route path="/dashboard/risk-management" element={<h1>Risk dashboard</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('4 actions required')).toBeTruthy();
    expect(latestRisk).toHaveBeenCalledWith('review', { throwOnError: true });
    expect(screen.getByText(/1[ ,]050[ ,]000.* once off for Life, Disability\./)).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
      '2 Coverage Gaps Identified',
      'Retirement projection below target',
      'No Valid Will on Record',
      'Tax Return Not Filed',
    ]);
    expect(screen.getByText('4 to review')).toBeTruthy();
    fireEvent.click(screen.getByText('Show all 10 insights'));
    for (const title of [
      'Medical Aid Review Season',
      'Investments Not Linked to Goals',
      'Beneficiary Nominations Incomplete',
      'Estate Duty Exposure',
      'Tax Deduction Headroom',
    ]) {
      expect(screen.getByText(title)).toBeTruthy();
    }
    expect(screen.getByText(/Estimated Refund: .*3[ ,]600/)).toBeTruthy();
    fireEvent.click(screen.getByText('Show fewer insights'));
    expect(screen.queryByText('Estate Duty Exposure')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View Risk Analysis' }));
    expect(await screen.findByText('Risk dashboard')).toBeTruthy();
  });

  it.each([
    [500000, 'Opportunity'],
    [500001, 'Review Recommended'],
    [1000000, 'Review Recommended'],
    [1000001, 'Action Required'],
  ] as const)(
    'classifies a standalone shortfall of %i as %s',
    async (finalRecommendedCover, severity) => {
      vi.setSystemTime(new Date(2026, 6, 15));
      latestRisk.mockResolvedValueOnce({
        finalNeeds: [{ label: 'Life', riskType: 'life', finalRecommendedCover }],
      });
      render(
        <MemoryRouter>
          <InsightsSection overview={assessed} clientId="covered" totalWealthValue={3500000} />
        </MemoryRouter>,
      );
      expect(await screen.findByText('1 Coverage Gap Identified')).toBeTruthy();
      expect(!!screen.queryByText('1 action required')).toBe(severity === 'Action Required');
      expect(!!screen.queryByText('1 to review')).toBe(severity === 'Review Recommended');
      expect(screen.getByText('1 total')).toBeTruthy();
      expect(screen.queryByText('Estate Duty Exposure')).toBeNull();
    },
  );

  it('shows established estate documents and no extra prompts before the review season', () => {
    vi.setSystemTime(new Date(2026, 7, 31));
    render(
      <MemoryRouter>
        <FinancialPillarCards overview={assessed} />
        <InsightsSection overview={assessed} clientId="" />
      </MemoryRouter>,
    );
    expect(screen.getByText('Will: Signed')).toBeTruthy();
    expect(screen.getByText('Nominations: Complete')).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();
    expect(screen.queryByText('Smart Insights')).toBeNull();
  });

  it('groups nonstandard policy categories with their review and cancellation statuses', () => {
    const view = render(<ProductHoldingsCard holdings={[]} />);
    expect(screen.queryByText('Product Holdings')).toBeNull();
    const statuses = ['Lapsed', 'Cancelled', 'Archived', 'Pending Review', 'Pending'];
    const holdings = statuses.map((status, i) => ({
      ...policy,
      id: String(i),
      policyNumber: 'Policy-' + i,
      category: 'legacy',
      status,
    }));
    view.rerender(<ProductHoldingsCard holdings={holdings} />);
    expect(screen.getByText('Other Products')).toBeTruthy();
    expect(screen.getByText('5 policies')).toBeTruthy();
    statuses.forEach((status, i) => {
      expect(screen.getByText(status).closest('tr')?.textContent).toContain('Policy-' + i);
    });
    expect(screen.getByText(/100[ ,]000/)).toBeTruthy();
  });
});
