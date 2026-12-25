/**
 * Home settles when a read fails and nothing is cached.
 *
 * In React Query v5 a refetch of a query that has never held data puts it
 * back to `pending`. The Home gated its loader on the policy-schemas query,
 * and the summary under it opens its own observer of that query
 * (`PortfolioCard`), which retries a failed query on mount. So a failed
 * schemas read flipped the page between the loader and the summary about
 * once a second, re-requesting the schemas, needs analyses, portfolio and
 * change requests each time, for as long as the tab stayed open.
 *
 * Only the network is stubbed here: the overview hook, the page and the
 * summary's own queries are the real ones.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/utils/api';

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'c1', firstName: 'Thandi', email: 't@example.com' } }),
}));
vi.mock('../../portal/TwoFactorPromptModal', () => ({ TwoFactorPromptModal: () => null }));
vi.mock('../../modals/ConsultationModal', () => ({ ConsultationModal: () => null }));
// These two read through their own clients rather than `api`.
vi.mock('../../admin/modules/esign/hooks', () => ({ useClientEnvelopes: () => ({ data: [] }) }));
vi.mock('../portfolio/hooks', () => ({ usePortfolioSummary: () => ({ data: undefined }) }));

const { HomeDashboardPage } = await import('../HomeDashboardPage');

const SCHEMAS = '/integrations/schemas/batch';
const POLICIES = '/integrations/policies?clientId=c1';

/** A risk policy as stored: keyed by field ID, which only the schema maps to a meaning. */
const STORED_POLICY = {
  id: 'p1',
  categoryId: 'risk_planning',
  data: { rp_2: 1_500_000, rp_premium: 850 },
};

let calls: string[] = [];
let responses: Record<string, () => unknown>;

const down = () => {
  throw new Error('Not found');
};

beforeEach(() => {
  calls = [];
  responses = {
    [POLICIES]: () => ({ policies: [STORED_POLICY] }),
    [SCHEMAS]: down,
    'profile/personal-info?key=user_profile%3Ac1%3Apersonal_info': () => ({
      success: true,
      data: { firstName: 'Thandi' },
    }),
    '/security/c1/activity?limit=50': () => ({ success: true, logs: [] }),
    '/fna/batch-status/client/c1': () => ({ success: true, data: [] }),
    '/client-portal/change-requests': () => ({ success: true, data: [] }),
  };
  vi.spyOn(api, 'get').mockImplementation(async (endpoint: string) => {
    calls.push(endpoint);
    const respond = responses[endpoint];
    if (!respond) throw new Error(`Unexpected request: ${endpoint}`);
    return respond() as never;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderHome() {
  // The app's own retry rule (AppProviders): one retry, here without the wait.
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: 1, retryDelay: 0, refetchOnWindowFocus: false },
    },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <HomeDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const count = (endpoint: string) => calls.filter((c) => c === endpoint).length;
const settle = () => new Promise((resolve) => setTimeout(resolve, 400));
/** The page loader (not the report button, which says "Loading your plan" while it waits). */
const loader = () =>
  screen.queryAllByRole('status').find((s) => s.textContent?.includes('Loading your plan')) ?? null;

describe('Home when a read fails', () => {
  it('shows "could not be loaded" and stays there when the schemas read fails', async () => {
    renderHome();

    // Without the schemas the stored figures cannot be read, so none are shown.
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Your plan could not be loaded',
    );
    const schemaReads = count(SCHEMAS);
    const allReads = calls.length;

    await settle();

    expect(screen.getByRole('alert').textContent).toContain('Your plan could not be loaded');
    expect(loader()).toBeNull();
    // One read and its one retry; nothing after the page settled.
    expect(schemaReads).toBeLessThanOrEqual(2);
    expect(count(SCHEMAS)).toBe(schemaReads);
    expect(calls.length).toBe(allReads);
  });

  it('shows the summary and stays there when the schemas read fails with no policies to read', async () => {
    responses[POLICIES] = () => ({ policies: [] });
    renderHome();

    await screen.findByRole('heading', { level: 1, name: /Thandi/ });
    await settle();
    const allReads = calls.length;
    const schemaReads = count(SCHEMAS);

    await settle();

    expect(screen.getByRole('heading', { level: 1, name: /Thandi/ })).toBeTruthy();
    expect(loader()).toBeNull();
    expect(screen.queryByText('Your plan could not be loaded')).toBeNull();
    // The summary's own schemas observer retries once when it mounts, and no more.
    expect(schemaReads).toBeLessThanOrEqual(4);
    expect(calls.length).toBe(allReads);
  });

  it('shows "could not be loaded" and stays there when the policies read fails', async () => {
    responses[POLICIES] = down;
    responses[SCHEMAS] = () => ({ schemas: {} });
    renderHome();

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Your plan could not be loaded',
    );
    const allReads = calls.length;

    await settle();

    expect(screen.getByRole('alert').textContent).toContain('Your plan could not be loaded');
    expect(loader()).toBeNull();
    expect(calls.length).toBe(allReads);
  });
});
