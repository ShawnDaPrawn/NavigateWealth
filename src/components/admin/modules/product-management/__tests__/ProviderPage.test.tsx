/**
 * A provider's page (design PM-Provider): its products, the policies the
 * firm holds for each, and where and when their data arrives. A provider's
 * name in the Providers list opens it, in the address (?provider=…).
 */
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  fetchProviders: vi.fn(),
  fetchPortfolioCatalogue: vi.fn(),
  fetchUploadHistory: vi.fn(),
  fetchPortalConnections: vi.fn(),
  fetchLatestPortalJob: vi.fn(),
  fetchPortalJobHistory: vi.fn(),
  fetchSchema: vi.fn(),
  fetchIntegrationConfig: vi.fn(),
  fetchProviderTerms: vi.fn(),
  updateProvider: vi.fn(),
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    productManagementApi: new Proxy(actual.productManagementApi, {
      get: (target, key: string) =>
        key in api ? api[key as keyof typeof api] : target[key as keyof typeof target],
    }),
  };
});

// The list's Inbox column: arrivals waiting, by provider.
const inbox = vi.hoisted(() => ({ waitingByProvider: null as Record<string, number> | null }));
vi.mock('../inbox/useInbox', () => ({
  useInboxList: () => ({ waitingByProvider: inbox.waitingByProvider }),
}));

import { ProviderManagementTab } from '../ProviderManagementTab';
import { arrivedText, providerProductRows, providerSummary, sourceOfEntry } from '../providerPage';

function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}

function renderAt(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <QueryClientProvider client={client}>
            <ProviderManagementTab />
            <Where />
          </QueryClientProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  return render(<RouterProvider router={router} />);
}

const allanGray = {
  id: 'ag',
  name: 'Allan Gray',
  categoryIds: ['retirement_planning', 'retirement_pre', 'investments_voluntary'],
  active: true,
  brokerConsultants: [],
  supportedProducts: [],
};

// The page writes when data arrived against the clock ("Today, 06:12"), so the
// clock is pinned. A "today" taken when this file loaded read "Yesterday" in a
// run that crossed midnight.
const NOW = new Date(2026, 11, 16, 9, 0);
const ARRIVED = new Date(2026, 11, 16, 6, 12);

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  inbox.waitingByProvider = null;
  api.fetchProviders.mockResolvedValue([allanGray]);
  // The portal agent card has its own tests (ProviderPortalCard.test.tsx).
  api.fetchPortalConnections.mockResolvedValue([]);
  api.fetchLatestPortalJob.mockResolvedValue(null);
  api.fetchPortalJobHistory.mockResolvedValue([]);
  // So is the wording card (ProviderWordingCard.test.tsx).
  api.fetchSchema.mockResolvedValue({ fields: [] });
  api.fetchIntegrationConfig.mockResolvedValue({
    fieldMapping: {},
    fieldBindings: [],
    settings: {},
  });
  // And the benefit names card (ProviderTermsCard.test.tsx).
  api.fetchProviderTerms.mockResolvedValue(null);
  api.fetchPortfolioCatalogue.mockResolvedValue([
    {
      providerId: 'ag',
      providerName: 'Allan Gray',
      categories: [
        {
          categoryId: 'retirement_pre',
          categoryLabel: 'Pre-retirement',
          policyCount: 41,
          clientCount: 30,
        },
        // Counted under a group the provider lists, which is not a product: not added.
        {
          categoryId: 'retirement_planning',
          categoryLabel: 'Retirement',
          policyCount: 2,
          clientCount: 2,
        },
      ],
    },
  ]);
  api.fetchUploadHistory.mockImplementation(async (_providerId: string, categoryId: string) =>
    categoryId === 'retirement_pre'
      ? [
          {
            fileName: 'Provider portal extraction',
            status: 'success',
            uploadedAt: ARRIVED.toISOString(),
          },
        ]
      : [],
  );
});

describe('ProviderPage', () => {
  it('shows each provider’s portal sign-in and what waits in the Inbox on the list', async () => {
    inbox.waitingByProvider = { ag: 2 };
    api.fetchPortalConnections.mockResolvedValue([
      { providerId: 'ag', providerName: 'Allan Gray', state: 'failed' },
    ]);
    renderAt('/?tab=providers');
    expect(await screen.findByText('Sign-in failed')).toBeTruthy();
    expect(screen.getByText('2 waiting')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Portal sign-in' })).toBeTruthy();
  });

  it('opens from the provider’s name in the list', async () => {
    renderAt('/?tab=providers');
    fireEvent.click(await screen.findByRole('button', { name: 'Allan Gray' }));
    expect(screen.getByTestId('where').textContent).toContain('provider=ag');
    expect(await screen.findByText('Products and how their data arrives')).toBeTruthy();
  });

  it('lists each product with its policies and where its data comes from', async () => {
    renderAt('/?tab=providers&provider=ag');
    expect(await screen.findByRole('heading', { level: 1, name: 'Allan Gray' })).toBeTruthy();
    // The group (Retirement) is not a product of its own.
    expect(await screen.findByText('2 products, 41 policies')).toBeTruthy();
    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    const pre = within(rows[1]);
    expect(pre.getByText('41')).toBeTruthy();
    expect(pre.getByText('Portal agent')).toBeTruthy();
    expect(pre.getByText('Today, 06:12')).toBeTruthy();
    expect(within(rows[2]).getByText('No policies yet')).toBeTruthy();
  });

  it('opens the policy book for a product, on that product', async () => {
    renderAt('/?module=product-management&tab=providers&provider=ag');
    fireEvent.click(await screen.findByRole('button', { name: /Policy book for Pre-retirement/ }));
    const where = new URLSearchParams(screen.getByTestId('where').textContent ?? '');
    expect(Object.fromEntries(where)).toEqual({
      module: 'product-management',
      tab: 'integrations',
      integration: 'ag',
      section: 'portfolio',
      category: 'retirement_pre',
    });
  });

  it('keeps the benefit names for a provider with no products, as extraction reads them', async () => {
    api.fetchProviders.mockResolvedValue([{ ...allanGray, categoryIds: [] }]);
    renderAt('/?tab=providers&provider=ag');
    expect(await screen.findByText(/No products yet/)).toBeTruthy();
    expect(await screen.findByText("Benefit names in Allan Gray's documents")).toBeTruthy();
    expect(api.fetchProviderTerms).toHaveBeenCalledWith('ag');
  });

  it('opens Edit details, and goes back to the list', async () => {
    renderAt('/?tab=providers&provider=ag');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('keeps what was typed when the provider cannot be saved', async () => {
    api.updateProvider.mockRejectedValue(new Error('The server is busy'));
    renderAt('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Allan Gray' }));
    const dialog = await screen.findByRole('dialog');
    const description = within(dialog).getByLabelText(/Description/) as HTMLTextAreaElement;
    fireEvent.change(description, { target: { value: 'Unit trusts and annuities' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.updateProvider).toHaveBeenCalled());
    expect(await within(dialog).findByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(description.value).toBe('Unit trusts and annuities');
  });

  it('falls back to the list for a provider that no longer exists', async () => {
    renderAt('/?tab=providers&provider=gone');
    expect(await screen.findByRole('button', { name: 'Allan Gray' })).toBeTruthy();
    // The stale parameter is dropped by an effect after the list renders.
    await waitFor(() => expect(screen.getByTestId('where').textContent).not.toContain('provider='));
  });
});

describe('providerPage model', () => {
  it('reads where data came from by the history entry’s name', () => {
    expect(sourceOfEntry({ fileName: 'Provider portal extraction' })).toBe('portal');
    expect(sourceOfEntry({ fileName: 'Portfolio update via API (bot)' })).toBe('agent');
    expect(sourceOfEntry({ fileName: 'AG book.xlsx' })).toBe('spreadsheet');
  });

  it('leaves counts and sources unknown, not zero, when they did not load', () => {
    const [row] = providerProductRows({
      categoryIds: ['retirement_pre'],
      catalogue: null,
      history: {},
    });
    expect(row.policies).toBeNull();
    expect(row.source).toBeNull();
    expect(providerSummary([row])).toBe('1 product');
  });

  it('shows the last success, and flags a failure after it', () => {
    const [row] = providerProductRows({
      categoryIds: ['retirement_pre'],
      catalogue: { providerId: 'ag', providerName: 'AG', categories: [] },
      history: {
        retirement_pre: [
          { fileName: 'a.xlsx', status: 'failed', uploadedAt: '2026-12-10T08:00:00Z' },
          { fileName: 'b.xlsx', status: 'success', uploadedAt: '2026-10-01T08:00:00Z' },
        ],
      },
    });
    expect(row).toMatchObject({
      policies: 0,
      source: 'spreadsheet',
      when: 'When uploaded',
      lastArrived: '2026-10-01T08:00:00Z',
      lastFailed: true,
    });
  });

  it('writes when data arrived plainly', () => {
    const now = new Date(2026, 11, 16, 9, 0);
    expect(arrivedText(null, now)).toBe('–');
    expect(arrivedText(new Date(2026, 11, 15, 18, 40).toISOString(), now)).toBe('Yesterday, 18:40');
    expect(arrivedText(new Date(2026, 9, 1, 8, 0).toISOString(), now)).toBe('1 Oct 2026');
  });
});
