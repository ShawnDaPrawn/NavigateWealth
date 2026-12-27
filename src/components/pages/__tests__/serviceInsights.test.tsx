/**
 * What the service pages tell a client about their own figures. Every sentence
 * here has to follow from the client's record: a default printed as advice sent
 * clients to their adviser about a tax return they had filed.
 */
import { screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { RetirementPlanningDashboardPage } from '../RetirementPlanningDashboardPage';
import { RiskManagementDashboardPage } from '../RiskManagementDashboardPage';
import { TaxPlanningDashboardPage } from '../TaxPlanningDashboardPage';
import { EstatePlanningDashboardPage } from '../EstatePlanningDashboardPage';
import { renderWithQueryClient } from '../../../test/utils';

const mocks = vi.hoisted(() => ({
  portfolio: {} as Record<string, unknown>,
  needs: [] as unknown[],
}));

vi.mock('@/utils/api', () => ({
  api: { get: vi.fn(async () => ({ fields: [], policies: [] })) },
}));
vi.mock('@/utils/wills/willsApi', () => ({
  willsApi: { status: async () => ({ enabled: false }) },
}));
vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'client-1', firstName: 'Ari', email: 'ari@example.test' } }),
}));
vi.mock('@/components/admin/modules/client-management', () => ({ planRowsFor: () => [] }));
vi.mock('@/components/admin/modules/risk-planning-fna', () => ({
  RiskPlanningFnaAPI: { getLatestPublished: async () => ({ finalNeeds: mocks.needs }) },
}));
vi.mock('@/components/portal/useServiceFnaSection', () => {
  const section = { scrollToPanel: () => {} };
  return { useServiceFnaSection: () => section };
});
vi.mock('@/components/portal/PortalQuoteFlowModal', () => ({ PortalQuoteFlowModal: () => null }));
vi.mock('@/components/modals/ConsultationModal', () => ({ ConsultationModal: () => null }));
vi.mock('@/components/portal/home/useClientPlan', () => ({
  clientFromUser: (user: unknown) => user,
  useClientPlanAndOverview: () => ({ plan: null, overview: null }),
}));
vi.mock('../portfolio/hooks', () => ({ usePortfolioSummary: () => ({ data: mocks.portfolio }) }));

function show(Page: () => React.JSX.Element, overview: Record<string, unknown>) {
  mocks.portfolio = {
    productHoldings: [],
    clientData: { totalWealthValue: 9_000_000 },
    financialOverview: overview,
  };
  renderWithQueryClient(
    <MemoryRouter>
      <Page />
    </MemoryRouter>,
  );
}
const text = () => document.body.textContent ?? '';

beforeEach(() => {
  mocks.needs = [];
});

it('says how much of the retirement goal the analysis projects, and that a gap remains', async () => {
  show(RetirementPlanningDashboardPage, {
    retirement: { status: 'on-track', progressToGoal: 72, monthlyContribution: 0, nextReview: '' },
  });
  await screen.findByRole('heading', { level: 1 });
  expect(text()).toContain('projects 72% of the capital you will need');
  expect(text()).not.toMatch(/stay on track|good progress/i);
});

it('says nothing about a tax return the practice has no record of', async () => {
  show(TaxPlanningDashboardPage, { tax: { status: 'not-assessed', returnStatus: 'unknown' } });
  await screen.findByRole('heading', { level: 1 });
  expect(text()).not.toMatch(/tax return not yet filed|hasn't been submitted/i);
});

it('keeps a monthly income shortfall apart from lump sum shortfalls', async () => {
  mocks.needs = [
    { label: 'Life cover', riskType: 'life', finalRecommendedCover: 1_200_000 },
    { label: 'Disability cover', riskType: 'disability', finalRecommendedCover: 300_000 },
    {
      label: 'Income protection (temporary)',
      riskType: 'incomeProtectionTemporary',
      finalRecommendedCover: 25_000,
    },
  ];
  show(RiskManagementDashboardPage, { risk: { status: 'on-track', deathCover: 1 } });
  await screen.findByText(/3 coverage gaps identified/i);
  expect(text().replace(/\u00a0/g, ' ')).toContain(
    'R1,500,000.00 across Life cover, Disability cover',
  );
  expect(text().replace(/\u00a0/g, ' ')).toContain(
    'R25,000.00 a month for Income protection (temporary)',
  );
  expect(text()).not.toMatch(/1[, ]525[, ]000/);
});

it('takes estate duty from the analysis and the age of a will from its date', async () => {
  show(EstatePlanningDashboardPage, {
    estate: {
      status: 'on-track',
      willStatus: 'unknown',
      willDate: '',
      lastUpdated: '2015-01-01',
      trustStatus: 'unknown',
      nominationStatus: 'unknown',
      estateDuty: 0,
    },
  });
  await screen.findByRole('heading', { level: 1 });
  expect(text()).not.toMatch(/will not yet drafted|may be outdated|estate duty exposure/i);
});
