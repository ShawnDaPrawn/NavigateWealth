import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { api } from '@/utils/api';
import { EmployeeBenefitsDashboardPage } from '../EmployeeBenefitsDashboardPage';
import { InvestmentManagementDashboardPage } from '../InvestmentManagementDashboardPage';
import { RetirementPlanningDashboardPage } from '../RetirementPlanningDashboardPage';
import { RiskManagementDashboardPage } from '../RiskManagementDashboardPage';
import { MedicalAidDashboardPage } from '../MedicalAidDashboardPage';
import { TaxPlanningDashboardPage } from '../TaxPlanningDashboardPage';
import { EstatePlanningDashboardPage } from '../EstatePlanningDashboardPage';
import { ProductsServicesPage } from '../ProductsServicesPage';
import { renderWithQueryClient } from '../../../test/utils';

vi.mock('@/utils/api', () => ({
  api: {
    get: vi.fn(async () => ({
      fields: [{ id: 'plan', name: 'Plan', type: 'text' }],
      policies: [],
    })),
  },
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
vi.mock('@/components/portal/useServiceFnaSection', () => ({ useServiceFnaSection: () => ({}) }));
vi.mock('@/components/portal/ServiceFnaPanel', () => ({ ServiceFnaPanel: () => null }));
vi.mock('@/components/portal/PortalQuoteFlowModal', () => ({
  PortalQuoteFlowModal: ({ isOpen, serviceId }: { isOpen: boolean; serviceId: string }) =>
    isOpen ? <div role="dialog">{serviceId}</div> : null,
}));
vi.mock('@/components/modals/ConsultationModal', () => ({ ConsultationModal: () => null }));
vi.mock('@/components/portal/home/useClientPlan', () => ({
  clientFromUser: (user: unknown) => user,
  useClientPlanAndOverview: () => ({ plan: null, overview: known.overview }),
}));
const known = vi.hoisted(() => ({ portfolio: undefined as unknown, overview: null as unknown }));
vi.mock('../portfolio/hooks', () => ({
  usePortfolioSummary: () => ({ data: known.portfolio }),
}));

beforeEach(() => {
  known.portfolio = { productHoldings: [] };
  known.overview = null;
});

it.each([
  ['Employee benefits', EmployeeBenefitsDashboardPage, 'employee_benefits', 'employee-benefits'],
  [
    'Investment management',
    InvestmentManagementDashboardPage,
    'investments',
    'investment-management',
  ],
  [
    'Retirement planning',
    RetirementPlanningDashboardPage,
    'retirement_planning',
    'retirement-planning',
  ],
  ['Risk management', RiskManagementDashboardPage, 'risk_planning', 'risk-management'],
  ['Medical aid', MedicalAidDashboardPage, 'medical_aid', 'medical-aid'],
  ['Tax planning', TaxPlanningDashboardPage, 'tax_planning', 'tax-planning'],
  ['Estate planning', EstatePlanningDashboardPage, 'estate_planning', 'estate-planning'],
] as const)(
  'loads the signed-in client’s policies and opens the right quote for %s',
  async (title, Page, category, service) => {
    vi.mocked(api.get).mockClear();
    renderWithQueryClient(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith(
      '/integrations/policies?clientId=client-1&categoryId=' + category,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Get a quote' }));
    expect(screen.getByRole('dialog').textContent).toBe(service);
  },
);

describe('what is worth a look', () => {
  const show = (Page: () => JSX.Element) =>
    renderWithQueryClient(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    );
  const overview = (area: string, status: string) => ({
    productHoldings: [],
    financialOverview: { [area]: { status } },
  });

  it.each([
    ['investment', InvestmentManagementDashboardPage, /Complete your investment assessment/i],
    ['retirement', RetirementPlanningDashboardPage, /Complete your retirement assessment/i],
    ['medicalAid', MedicalAidDashboardPage, /Complete your medical aid assessment/i],
    ['tax', TaxPlanningDashboardPage, /Get a tax assessment/i],
    ['estate', EstatePlanningDashboardPage, /Complete your estate assessment/i],
  ] as const)(
    'asks for an assessment of %s only when it is known that there is none',
    async (area, Page, advice) => {
      // A client with a published analysis was told to complete one whenever the
      // summary was still loading, and for good when it could not be loaded.
      known.portfolio = undefined;
      const loading = show(Page);
      expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy();
      expect(screen.queryByText(advice)).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Worth a look' })).toBeNull();
      loading.unmount();

      known.portfolio = overview(area, 'not-assessed');
      const missing = show(Page);
      expect(await screen.findByText(advice)).toBeTruthy();
      missing.unmount();

      known.portfolio = overview(area, 'on-track');
      show(Page);
      expect(await screen.findByRole('heading', { name: 'Worth a look' })).toBeTruthy();
      expect(screen.queryByText(advice)).toBeNull();
    },
  );

  it('does not say that there are no employee benefits before that is known', async () => {
    known.portfolio = undefined;
    const loading = show(EmployeeBenefitsDashboardPage);
    expect(await screen.findByRole('heading', { name: 'Employee benefits' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Worth a look' })).toBeNull();
    loading.unmount();

    known.portfolio = { productHoldings: [] };
    show(EmployeeBenefitsDashboardPage);
    expect(await screen.findByText(/No employee benefits on record/i)).toBeTruthy();
  });

  it('does not say that nothing needs the client when the risk analysis cannot be read', async () => {
    const analysis = (status: string, finalNeeds?: unknown[]) => ({
      fnaStatuses: [{ key: 'risk', status, loading: status === 'loading' }],
      fnaResultsMap: { risk: finalNeeds ? { finalNeeds } : null },
      policiesByCategory: {},
    });
    const showWith = async (overview: unknown) => {
      cleanup();
      known.overview = overview;
      show(RiskManagementDashboardPage);
      expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy();
    };
    for (const notKnown of [null, analysis('loading'), analysis('error')]) {
      await showWith(notKnown);
      expect(screen.queryByRole('heading', { name: 'Worth a look' })).toBeNull();
    }
    await showWith(analysis('draft'));
    expect(await screen.findByText(/^complete your risk assessment$/i)).toBeTruthy();
    await showWith(
      analysis('published', [
        { riskType: 'incomeProtectionTemporary', label: 'Income', finalRecommendedCover: 300 },
        { riskType: 'life', label: 'Life', finalRecommendedCover: 0 },
      ]),
    );
    expect(await screen.findByText(/1 coverage gap identified/i)).toBeTruthy();
  });
});

it('filters the service directory case insensitively and handles no match', () => {
  render(
    <MemoryRouter>
      <ProductsServicesPage />
    </MemoryRouter>,
  );
  const search = screen.getByPlaceholderText('Find a service...');
  fireEvent.change(search, { target: { value: 'MEDICAL' } });
  expect(screen.getByText('Medical Aid')).toBeTruthy();
  expect(screen.queryByText('Retirement Planning')).toBeNull();
  fireEvent.change(search, { target: { value: 'unlisted service' } });
  expect(screen.getByText('No services found')).toBeTruthy();
});
