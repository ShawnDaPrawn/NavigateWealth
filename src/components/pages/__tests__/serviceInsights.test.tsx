/**
 * What the service pages tell a client about their own figures. Every sentence
 * here has to follow from the client's record: a default printed as advice sent
 * clients to their adviser about a tax return they had filed.
 */
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { RetirementPlanningDashboardPage } from '../RetirementPlanningDashboardPage';
import { RiskManagementDashboardPage } from '../RiskManagementDashboardPage';
import { TaxPlanningDashboardPage } from '../TaxPlanningDashboardPage';
import { EstatePlanningDashboardPage } from '../EstatePlanningDashboardPage';
import { renderWithQueryClient } from '../../../test/utils';

const mocks = vi.hoisted(() => ({
  portfolio: {} as Record<string, unknown>,
  /** What the client's overview holds; null while it loads. */
  overview: null as Record<string, unknown> | null,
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
vi.mock('@/components/admin/modules/client-management', async () => ({
  planRowsFor: () => [],
  ...(await import('@/components/admin/modules/client-management/components/clientOverview/fnaExtract')),
}));
vi.mock('@/components/portal/useServiceFnaSection', () => {
  const section = { scrollToPanel: () => {} };
  return { useServiceFnaSection: () => section };
});
vi.mock('@/components/portal/PortalQuoteFlowModal', () => ({ PortalQuoteFlowModal: () => null }));
vi.mock('@/components/modals/ConsultationModal', () => ({ ConsultationModal: () => null }));
vi.mock('@/components/portal/home/useClientPlan', () => ({
  clientFromUser: (user: unknown) => user,
  useClientPlanAndOverview: () => ({ plan: null, overview: mocks.overview }),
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
  mocks.overview = null;
});
afterEach(() => vi.useRealTimers());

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

/** The overview of a client whose risk analysis is published. */
const riskOverview = (finalNeeds: unknown[], over: Record<string, unknown> = {}) => ({
  fnaStatuses: [{ key: 'risk', status: 'published', loading: false }],
  fnaResultsMap: { risk: { finalNeeds } },
  policiesByCategory: {},
  loadError: null,
  ...over,
});

it('keeps a monthly income shortfall apart from lump sum shortfalls', async () => {
  mocks.overview = riskOverview([
    { label: 'Life cover', riskType: 'life', finalRecommendedCover: 1_200_000 },
    { label: 'Disability cover', riskType: 'disability', finalRecommendedCover: 300_000 },
    { label: 'Severe illness cover', riskType: 'severeIllness', finalRecommendedCover: 0 },
    {
      label: 'Income protection (temporary)',
      riskType: 'incomeProtectionTemporary',
      finalRecommendedCover: 25_000,
    },
  ]);
  show(RiskManagementDashboardPage, {});
  await screen.findByText(/3 coverage gaps identified/i);
  expect(text().replace(/\u00a0/g, ' ')).toContain(
    'R1,500,000.00 across Life cover, Disability cover',
  );
  expect(text().replace(/\u00a0/g, ' ')).toContain(
    'R25,000.00 a month for Income protection (temporary)',
  );
  expect(text()).not.toMatch(/1[, ]525[, ]000/);
});

const holding = (area: string, data: Record<string, unknown>) => ({
  policiesByCategory: { [area]: [{ data }] },
});
it.each([
  ['is said when none is on record', {}, true],
  ['is said beside income cover only', holding('risk', { risk_temporary_icb: 30_000 }), true],
  ['is not said beside a policy', holding('risk', { risk_severe_illness: '500000' }), false],
  ['is said beside a pension only', holding('employee', { eb_pension_fund_value: 9e5 }), true],
  ['is not said of group cover', holding('employee', { eb_group_life_cover: 750_000 }), false],
  ['is not said when the policies cannot be read', { loadError: new Error('offline') }, false],
])('having no cover %s', async (_, over, said) => {
  mocks.overview = riskOverview(
    [{ label: 'Life cover', riskType: 'life', finalRecommendedCover: 1_200_000 }],
    over,
  );
  show(RiskManagementDashboardPage, {});
  await screen.findByText(/1 coverage gap identified/i);
  expect(screen.queryByText(/no active risk cover/i) !== null).toBe(said);
});

it('counts cover that stands in the analysis before its policy is on record', async () => {
  mocks.overview = riskOverview([
    { label: 'Life cover', riskType: 'life', existingCoverTotal: 8e5, finalRecommendedCover: 4e5 },
  ]);
  show(RiskManagementDashboardPage, {});
  await screen.findByText(/1 coverage gap identified/i);
  expect(screen.queryByText(/no active risk cover/i)).toBeNull();
});

it.each([
  [-3, /risk review overdue/i],
  [30, /risk cover review is due in 30 days/i],
  [200, null],
])('says when the yearly review is due: %i days from now', async (days, words) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-15T08:00:00.000Z') });
  const nextReviewDue = new Date(Date.now() + days * 86_400_000).toISOString();
  mocks.overview = riskOverview([{ label: 'Life cover', riskType: 'life' }], {
    fnaStatuses: [{ key: 'risk', status: 'published', loading: false, nextReviewDue }],
  });
  show(RiskManagementDashboardPage, {});
  await screen.findByRole('heading', { name: 'Worth a look' });
  if (words) expect(text()).toMatch(words);
  else expect(text()).not.toMatch(/review (overdue|is due)/i);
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
