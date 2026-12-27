import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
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
vi.mock('@/components/admin/modules/client-management', () => ({ planRowsFor: () => [] }));
vi.mock('@/components/admin/modules/risk-planning-fna', () => ({
  RiskPlanningFnaAPI: {
    getLatestPublished: async () => ({
      finalNeeds: [
        { label: 'Income', finalRecommendedCover: 300 },
        { label: 'Life', finalRecommendedCover: 0 },
      ],
    }),
  },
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
  useClientPlanAndOverview: () => ({ plan: null, overview: null }),
}));
vi.mock('../portfolio/hooks', () => {
  const data = { productHoldings: [] };
  return { usePortfolioSummary: () => ({ data }) };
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
