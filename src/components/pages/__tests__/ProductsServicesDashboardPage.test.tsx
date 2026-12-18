/**
 * The client's Policies page: one section per area with the adviser's verdict,
 * open instructions marked on their policy, and phone-sized tap targets.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HomePlan } from '../../portal/home/homePlan';

const allHoldings = [
  {
    id: 'life1',
    category: 'life',
    provider: 'Discovery',
    product: 'Life Plan',
    policyNumber: '5100482217',
    value: 3_000_000,
    premium: 1480,
    status: 'Active',
    updatedAt: '2026-09-02T08:00:00Z',
  },
  {
    id: 'ra',
    category: 'retirement',
    provider: 'Allan Gray',
    product: 'Retirement Annuity',
    policyNumber: 'AGRA-204417',
    value: 1_310_000,
    premium: 1500,
    status: 'Active',
  },
  {
    id: 'car',
    category: 'shortTerm',
    provider: 'Santam',
    product: 'Car and home',
    policyNumber: 'ST-1',
    value: 0,
    premium: 900,
    status: 'Active',
  },
];

let holdings: typeof allHoldings = allHoldings;
const sendChangeRequest = vi.fn(async (..._args: unknown[]) => ({ submissionId: 's2' }));

const area = (id: string, status: string, extra = {}) => ({
  id,
  title: id,
  subtitle: '',
  status,
  headline: '',
  monthly: 0,
  href: '',
  ...extra,
});
const plan = {
  areas: [
    area('risk', 'shortfall', {
      headline: 'Life cover R3,000,000',
      against: 'of R6,000,000 needed',
    }),
    area('medical', 'not-reviewed'),
    area('retirement', 'not-reviewed'),
    area('investment', 'not-reviewed'),
    area('estate', 'not-reviewed'),
  ],
  reviewedCount: 1,
  state: 'partial',
  // The client's own life cover, as Home counts it: not the disability or
  // business cover that also sits in the life bucket.
  lifeCover: 2_500_000,
  retirement: { reviewed: false, saved: 0, monthlyIn: 0 },
} as unknown as HomePlan;

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'c1', email: 'c@example.com', firstName: 'Thandi' } }),
}));
vi.mock('../portfolio/hooks', () => ({
  usePortfolioSummary: () => ({ data: { productHoldings: holdings }, isLoading: false }),
}));
vi.mock('../../portal/home/useClientPlan', async (importActual) => ({
  ...(await importActual<typeof import('../../portal/home/useClientPlan')>()),
  useClientPlanAndOverview: () => ({
    plan,
    overview: { policiesByCategory: {}, fnaResultsMap: {}, fnaStatuses: [] },
  }),
}));
const save = vi.fn();
vi.mock('../productsServices/schedule/schedulePdf', () => ({
  buildSchedulePdf: vi.fn(async () => ({ save })),
}));
vi.mock('../productsServices/changeRequestApi', async (importActual) => ({
  ...(await importActual<typeof import('../productsServices/changeRequestApi')>()),
  sendChangeRequest: (...args: unknown[]) => sendChangeRequest(...args),
  listChangeRequests: vi.fn(async () => [
    {
      id: 's1',
      status: 'pending',
      submittedAt: '2026-12-10T08:00:00Z',
      holdingId: 'ra',
      serviceLabel: 'Retirement Planning',
      provider: 'Allan Gray',
      productName: 'Retirement Annuity',
      changeTypeLabel: 'Bank account change',
    },
  ]),
}));
vi.mock('../../portal/PortalQuoteFlowModal', () => ({
  PortalQuoteFlowModal: ({ isOpen, serviceId }: { isOpen: boolean; serviceId: string | null }) =>
    isOpen ? <div>Quote for {serviceId}</div> : null,
}));
vi.mock('../../portal/ServiceFnaModal', () => ({
  ServiceFnaModal: ({ title }: { title: string }) => <div>Discovery: {title}</div>,
}));

import { ProductsServicesDashboardPage } from '../ProductsServicesDashboardPage';

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ProductsServicesDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function section(name: string) {
  return screen.getByRole('heading', { level: 2, name }).closest('section') as HTMLElement;
}

describe('Policies page', () => {
  beforeEach(() => {
    holdings = allHoldings;
  });

  it('shows one section per area held, with the verdict from a published analysis', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Policies' })).toBeTruthy();
    const protection = section('Protection');
    expect(within(protection).getByText('Shortfall')).toBeTruthy();
    expect(within(protection).getByText('of R6,000,000 needed')).toBeTruthy();
    expect(within(protection).getByText(/Policy 5100482217 · Updated 02 Sep 2026/)).toBeTruthy();
    expect(within(section('Retirement')).getByText('Not reviewed')).toBeTruthy();
  });

  // Codex review on #797: the total summed every risk holding's cover.
  it('totals life cover as Home does, from the client’s own life cover', () => {
    renderPage();
    const tile = screen.getByText('Life cover').parentElement!;
    expect(within(tile).getByText('R2,500,000')).toBeTruthy();
  });

  it('opens a policy on its area page, and keeps other policies without a link', () => {
    renderPage();
    expect(
      within(section('Protection'))
        .getByRole('link', { name: 'Open Discovery Life Plan' })
        .getAttribute('href'),
    ).toBe('/dashboard/risk-management');
    const other = section('Other policies');
    expect(within(other).getByText('Santam Car and home')).toBeTruthy();
    expect(within(other).queryByRole('link')).toBeNull();
  });

  it('marks a policy with an instruction the practice has not closed', async () => {
    renderPage();
    expect(await within(section('Retirement')).findByText('Change in progress')).toBeTruthy();
    expect(within(section('Protection')).queryByText('Change in progress')).toBeNull();
  });

  it('offers a quote and needs discovery for areas not held', () => {
    renderPage();
    const notHeld = section('Not held through us');
    expect(within(notHeld).getByText('Medical aid')).toBeTruthy();
    expect(within(notHeld).queryByText('Protection')).toBeNull();
    const medicalRow = within(notHeld).getByText('Medical aid').closest('li') as HTMLElement;
    fireEvent.click(within(medicalRow).getByRole('button', { name: 'Get a quote' }));
    expect(screen.getByText('Quote for medical-aid')).toBeTruthy();
    fireEvent.click(within(medicalRow).getByRole('button', { name: 'Needs discovery' }));
    expect(screen.getByText('Discovery: Medical Aid FNA')).toBeTruthy();
  });

  it('puts the client’s instructions on their own tab, counting those in progress', async () => {
    renderPage();
    const instructions = await screen.findByRole('tab', { name: /Instructions/ });
    expect(instructions.textContent).toBe('Instructions1 in progress');
    const policies = screen.getByRole('tab', { name: /Policies/ });
    expect(policies.getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('heading', { name: 'Your requests' })).toBeNull();
    fireEvent.click(instructions);
    expect(screen.getByRole('heading', { name: 'Your requests' })).toBeTruthy();
    expect(screen.getByText('Bank account change')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2, name: 'Protection' })).toBeNull();
    fireEvent.click(policies);
    expect(screen.getByRole('heading', { level: 2, name: 'Protection' })).toBeTruthy();
  });

  it('gives an instruction on a policy and files it against that policy', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Give an instruction' }));
    const dialog = screen.getByRole('dialog', { name: 'Give an instruction' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send instruction' }));
    await waitFor(() => expect(sendChangeRequest).toHaveBeenCalledTimes(1));
    expect(sendChangeRequest.mock.calls[0][0]).toMatchObject({
      holdingId: 'life1',
      service: 'risk-management',
      provider: 'Discovery',
      clientName: 'Thandi',
    });
  });

  it('downloads the portfolio schedule as at the moment it is asked for', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Download schedule' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toMatch(
      /^Navigate Wealth - Portfolio schedule \d{4}-\d{2}-\d{2}\.pdf$/,
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers no schedule when nothing is on record', () => {
    holdings = [];
    renderPage();
    expect(screen.queryByRole('button', { name: 'Download schedule' })).toBeNull();
  });

  it('keeps every link and button at least 44px tall', () => {
    const { container } = renderPage();
    const targets = container.querySelectorAll('a, button');
    expect(targets.length).toBeGreaterThan(5);
    targets.forEach((target) => expect(target.className).toContain('min-h-[44px]'));
  });

  it('says plainly when nothing is on record, and offers the adviser at a full-size tap', () => {
    holdings = [];
    const { container } = renderPage();
    expect(screen.getByText('No policies on record yet')).toBeTruthy();
    const message = screen.getByRole('link', { name: 'Message your adviser' });
    expect(message.getAttribute('href')).toBe('/communication');
    container
      .querySelectorAll('a, button')
      .forEach((target) => expect(target.className).toContain('min-h-[44px]'));
  });
});
