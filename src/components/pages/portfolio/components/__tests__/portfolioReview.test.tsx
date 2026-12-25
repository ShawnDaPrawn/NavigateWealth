import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { PDFPortfolioReport } from '@/components/features/portfolio/PDFPortfolioReport';
import { FinancialPillarCards } from '../PillarCards';
import { InsightsSection } from '../InsightsSection';
import { RecommendationsSection } from '../RecommendationsSection';
import { BookingModal } from '../BookingModal';
import { DocumentUploadModal } from '../DocumentUploadModal';
import { DocumentsCard } from '../DocumentsCard';
import { ProductHoldingsCard } from '../ProductHoldingsCard';
vi.mock('@/components/admin/modules/risk-planning-fna', () => ({
  RiskPlanningFnaAPI: { getLatestPublished: async () => null },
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
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <FinancialPillarCards overview={overview} />
        <InsightsSection overview={overview} clientId="client" />
      </MemoryRouter>
    </QueryClientProvider>,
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
