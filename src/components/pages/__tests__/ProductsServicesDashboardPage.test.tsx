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
const investmentArea = area('investment', 'not-reviewed');
const plan = {
  areas: [
    area('risk', 'shortfall', {
      headline: 'Life cover R3,000,000',
      against: 'of R6,000,000 needed',
    }),
    area('medical', 'not-reviewed'),
    area('retirement', 'not-reviewed'),
    investmentArea,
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
// The plan's rows as `planRowsFor` gives them: life cover measured, the rest not.
vi.mock('../../admin/modules/client-management', async (importActual) => ({
  ...(await importActual<typeof import('../../admin/modules/client-management')>()),
  planRowsFor: () => [
    {
      need: 'Life cover',
      status: 'shortfall',
      statusLabel: 'Shortfall',
      inPlace: 'R\u00a03\u00a0000\u00a0000',
      coverRatio: 0.5,
      recommended: 'R\u00a06\u00a0000\u00a0000',
      gap: 'R\u00a03\u00a0000\u00a0000',
      analysis: 'Reviewed 3 Sep 2026',
    },
    {
      need: 'Retirement',
      status: 'unmeasured',
      statusLabel: 'Not reviewed yet',
      inPlace: 'R\u00a01\u00a0310\u00a0000 saved',
      recommended: '—',
      gap: '—',
      analysis: 'Not reviewed yet',
    },
  ],
}));
const save = vi.fn();
vi.mock('../productsServices/schedule/schedulePdf', () => ({
  buildSchedulePdf: vi.fn(async () => ({ save })),
}));
vi.mock('../productsServices/changeRequestApi', async (importActual) => ({
  ...(await importActual<typeof import('../productsServices/changeRequestApi')>()),
  sendChangeRequest: (...args: unknown[]) => sendChangeRequest(...args),
  listChangeRequests: vi.fn(async () => requestsList),
}));
const ONE_REQUEST = [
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
];
let requestsList: typeof ONE_REQUEST = ONE_REQUEST;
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

const text = (el: Element) => (el.textContent ?? '').replace(/\u00a0/g, ' ');

function section(name: string) {
  return screen.getByRole('heading', { level: 2, name }).closest('section') as HTMLElement;
}

describe('Policies page', () => {
  beforeEach(() => {
    holdings = allHoldings;
    requestsList = ONE_REQUEST;
    investmentArea.status = 'not-reviewed';
  });

  it('shows one card per area held, with its needs against the published plan', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Policies' })).toBeTruthy();
    const protection = section('Protection');
    const measured = within(protection).getByRole('list', { name: 'Protection against your plan' });
    expect(within(measured).getByText('Shortfall')).toBeTruthy();
    expect(text(measured)).toContain('of R 6 000 000');
    expect(within(protection).getByText(/Policy 5100482217 · Updated 02 Sep 2026/)).toBeTruthy();
    // Measured by an analysis, but none published for it yet.
    expect(text(section('Retirement'))).toContain('Not reviewed yet');
    expect(
      within(section('Retirement')).queryByRole('list', { name: /against your plan/ }),
    ).toBeNull();
  });

  // Codex review on #797: the total summed every risk holding's cover.
  it('totals life cover as Home does, from the client’s own life cover', () => {
    renderPage();
    const figures = screen.getByRole('region', { name: 'Across your policies' });
    expect(text(figures)).toContain('R 2 500 000');
    expect(text(figures)).toContain('of R 6 000 000 needed');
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

  it('lists the client’s instructions beside their policies, counting those in progress', async () => {
    renderPage();
    const instructions = section('Your instructions');
    expect(await within(instructions).findByText('Bank account change')).toBeTruthy();
    expect(within(instructions).getByText('1 in progress')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Protection' })).toBeTruthy();
  });

  it('gives an instruction on a policy and files it against that policy', async () => {
    renderPage();
    // The header and the instructions card both offer it.
    fireEvent.click(screen.getAllByRole('button', { name: 'Give an instruction' })[0]);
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

  it('with nothing held, runs the areas we can look at across the page, with no rail', () => {
    holdings = [];
    requestsList = [];
    renderPage();
    expect(screen.queryByRole('complementary')).toBeNull();
    const areas = section('Not held through us');
    expect(within(areas).getAllByRole('listitem')).toHaveLength(7);
    expect(screen.queryByRole('region', { name: 'Across your policies' })).toBeNull();
  });

  // Codex review on #845: the rail, and the instructions in it, went with the last policy.
  it('keeps the client’s instructions once no policy remains', async () => {
    holdings = [];
    renderPage();
    const rail = await screen.findByRole('complementary');
    expect(await within(rail).findByText('Bank account change')).toBeTruthy();
    expect(within(rail).queryByText('Not held through us')).toBeNull();
  });

  // Codex review on #845: investment goals have no single target, so their row
  // is never "measured"; the area is reviewed once its analysis is published.
  it('does not call an area with a published analysis "not reviewed"', () => {
    holdings = [
      ...allHoldings,
      {
        id: 'ut',
        category: 'investment',
        provider: 'Old Mutual',
        product: 'Unit Trusts',
        policyNumber: 'OM-1',
        value: 400_000,
        premium: 0,
        status: 'Active',
      },
    ];
    investmentArea.status = 'on-track';
    renderPage();
    expect(text(section('Investments'))).not.toContain('Not reviewed yet');
    expect(text(section('Retirement'))).toContain('Not reviewed yet');
  });

  // Codex review on #845: the meter used the analysis's saved cover, not the
  // figure above it.
  it('fills the life cover meter from the cover it shows', () => {
    renderPage();
    const figures = screen.getByRole('region', { name: 'Across your policies' });
    const meter = within(figures).getByRole('img', { name: '41.7% of the life cover you need' });
    const fill = meter.querySelector('i')!;
    expect(parseFloat(fill.style.width)).toBeCloseTo((2_500_000 / 6_000_000) * 100);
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
