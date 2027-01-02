import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const auth = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('../../../../auth/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { role: auth.role, firstName: 'Shawn' } }),
}));

const day = vi.hoisted(() => (offset: number) => {
  const at = Date.now() + 2 * 3_600_000 + offset * 86_400_000;
  return new Date(at).toISOString().slice(0, 10); // Johannesburg is UTC+2.
});
const data = vi.hoisted(() => ({
  errors: { stats: false, tasks: false },
  refetchFigures: vi.fn(),
  refetchTasks: vi.fn(),
}));
vi.mock('../hooks', () => ({
  useDashboardData: () => ({
    stats: { total_clients: 187, pending_tasks: 203, new_this_month: 0, new_last_month: 0 },
    metrics: { activePolicies: 8, newPoliciesCount: 0, completedFNAs: 0, pendingFNAs: 0 },
    tasks: [
      { id: 't1', title: 'Pay FSCA levy', due_date: day(0), priority: 'high' },
      { id: 't2', title: 'Reply to enquiry', due_date: day(-9), priority: 'low' },
    ],
    activities: [],
    loading: false,
    error: null,
    refetch: vi.fn(),
    errors: data.errors,
    refetchFigures: data.refetchFigures,
    refetchTasks: data.refetchTasks,
    loadingStates: { stats: false, metrics: false, tasks: false, activities: false },
  }),
  useDashboardKPIs: () => ({
    kpis: [],
    loading: false,
  }),
}));

const api = vi.hoisted(() => ({
  lastRun: null as null | { timestamp: string },
  getPage: vi.fn(),
}));
vi.mock('../api', () => ({
  taskStatsApi: { getStats: vi.fn().mockResolvedValue({ open: 203, completed: 27 }) },
  systemHealthApi: {
    getLastCleanupRun: () => Promise.resolve(api.lastRun),
    runCleanup: vi.fn(),
  },
  adminAuditApi: {
    getPage: (...args: unknown[]) => api.getPage(...args),
    getActors: () => Promise.resolve([]),
    getAll: vi.fn(),
  },
}));

vi.mock('../../../hooks/usePendingCounts', () => ({
  usePendingCounts: () => ({
    applications: { count: 183 },
    submissions: { count: 1 },
    issues: { count: 3 },
  }),
}));

const open = vi.hoisted(() => ({ only: null as null | string[], unknown: false }));
vi.mock('../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({
    can: (module: string) => open.unknown || (open.only?.includes(module) ?? true),
    isLoading: open.unknown,
  }),
}));

// Cards with their own data are covered elsewhere.
vi.mock('../components/RecentNotesWidget', () => ({ RecentNotesWidget: () => null }));
vi.mock('../components/PublicationsCard', () => ({ PublicationsCard: () => <p>Publications</p> }));
vi.mock('../components/NewsletterKPICard', () => ({ NewsletterKPICard: () => <p>Newsletter</p> }));

import { taskStatsApi } from '../api';
import { DashboardModule } from '../DashboardModule';
import { BreadcrumbContext } from '../../../layout/page/breadcrumbContext';

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderAt(url = '/admin', props: Parameters<typeof DashboardModule>[0] = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <DashboardModule {...props} />
        <Search />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.getPage.mockResolvedValue({ entries: [], total: 0 });
});

afterEach(() => {
  cleanup();
  auth.role = 'admin';
  open.only = null;
  open.unknown = false;
  data.errors.stats = false;
  data.errors.tasks = false;
  api.lastRun = null;
  vi.clearAllMocks();
});

describe('Dashboard', () => {
  it('has the H1 "Dashboard" with the greeting and date as its description', () => {
    renderAt();
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeDefined();
    expect(screen.getByText(/^Good (morning|afternoon|evening), Shawn · /)).toBeDefined();
  });

  it('shows the standard No access state to non-admins', () => {
    auth.role = 'adviser';
    renderAt();
    expect(screen.getByText("You don't have access to the dashboard")).toBeDefined();
    expect(screen.queryByRole('heading', { level: 1, name: 'Dashboard' })).toBeNull();
  });

  it('summarises what needs attention, one click to each list', () => {
    const onModuleChange = vi.fn();
    renderAt('/admin', { onModuleChange });
    expect(screen.getByText('Needs your attention')).toBeDefined();
    expect(screen.getByText('Applications to review')).toBeDefined();
    // One of the two listed is due today; the other is overdue, and only it says so.
    expect(screen.getByText('Task due today').closest('button')!.textContent).toMatch(/^1/);
    expect(screen.getAllByText('Overdue')).toHaveLength(1);
    fireEvent.click(screen.getByText('Open issues').closest('button')!);
    expect(onModuleChange).toHaveBeenCalledWith('issues');
  });

  it('goes straight to a new Record of Advice', () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'New advice record' }));
    expect(screen.getByTestId('search').textContent).toBe(
      '?module=advice-engine&tab=records&record=new',
    );
  });

  it('leaves out the cards and links of modules that the person cannot open', () => {
    open.only = ['clients', 'calendar'];
    renderAt();
    expect(screen.queryByText('Needs your attention')).toBeNull();
    for (const card of ['Due today', 'Publications', 'Newsletter']) {
      expect(screen.queryByText(card)).toBeNull();
    }
    const actions = within(screen.getByLabelText('Quick actions')).getAllByRole('button');
    expect(actions.map((action) => action.textContent)).toEqual([
      'New client',
      'Find client',
      'Calendar',
    ]);
    expect(screen.getByText('Practice at a glance')).toBeDefined();
    expect(taskStatsApi.getStats).not.toHaveBeenCalled();
    cleanup();

    open.only = ['issues'];
    renderAt();
    const waiting = screen.getByText('Needs your attention').closest('section')!;
    expect(within(waiting).getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByLabelText('Quick actions')).toBeNull();
  });

  it('asks a module for nothing before it is known what the person can open', () => {
    open.unknown = true;
    renderAt();
    expect(screen.queryByText('Publications')).toBeNull();
    expect(screen.queryByText('Newsletter')).toBeNull();
    expect(taskStatsApi.getStats).not.toHaveBeenCalled();
    // Their places are kept meanwhile.
    expect(document.querySelectorAll('[aria-busy="true"]')).toHaveLength(2);
  });

  it('shows the health status on the System health button', async () => {
    api.lastRun = { timestamp: new Date(Date.now() - 9 * 86_400_000).toISOString() };
    renderAt();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /System health/ }).textContent).toContain(
        'Overdue',
      ),
    );
  });

  it('opens the audit trail as a page with its own address, and Back returns', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Audit trail' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Audit trail' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('search').textContent).toBe('?view=audit');
    expect(screen.getByRole('button', { name: /Export CSV/ })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Back to dashboard' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Dashboard' }));
    expect(screen.getByTestId('search').textContent).toBe('');
  });

  it('reads the audit filters from the address, and Back takes them out of it', async () => {
    renderAt('/admin?view=audit&category=security&severity=critical&period=30d');
    await waitFor(() => expect(api.getPage).toHaveBeenCalled());
    expect(api.getPage).toHaveBeenCalledWith({
      category: 'security',
      severity: 'critical',
      limit: 50,
    });
    expect(await screen.findByText('No entries match your filters')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Back to dashboard' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Dashboard' }));
    // The dashboard's own period stays; the audit trail's filters go.
    expect(screen.getByTestId('search').textContent).toBe('?period=30d');
  });

  it('shows an inline error with Try again on the card that failed', () => {
    data.errors.stats = true;
    data.errors.tasks = true;
    renderAt();
    const alerts = screen.getAllByRole('alert');
    expect(alerts.map((a) => a.textContent)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Couldn't load the practice figures"),
        expect.stringContaining("Couldn't load tasks due today"),
      ]),
    );
    const retries = screen.getAllByRole('button', { name: /Try again/ });
    retries.forEach((b) => fireEvent.click(b));
    expect(data.refetchFigures).toHaveBeenCalled();
    expect(data.refetchTasks).toHaveBeenCalled();
    // The rest of the page still works.
    expect(screen.getByText('Quick actions')).toBeDefined();
  });

  it('opens a task due today straight from its Open button', () => {
    const onViewTask = vi.fn();
    renderAt('/admin', { onViewTask });
    fireEvent.click(screen.getByRole('button', { name: 'Open Pay FSCA levy' }));
    expect(onViewTask).toHaveBeenCalledWith('t1');
  });

  it('sets the top-bar breadcrumb on the audit trail', async () => {
    const setTrail = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <BreadcrumbContext.Provider value={{ trail: [], setTrail }}>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/admin?view=audit']}>
            <DashboardModule />
          </MemoryRouter>
        </QueryClientProvider>
      </BreadcrumbContext.Provider>,
    );
    await waitFor(() => expect(setTrail).toHaveBeenLastCalledWith([{ label: 'Audit trail' }]));
  });

  it('switches the period from the segmented control and keeps it in the address', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Last 30 days' }));
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?period=30d'));
    expect(screen.getByRole('button', { name: 'Last 30 days' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('shows the error state with Try again when the audit trail cannot load', async () => {
    api.getPage.mockRejectedValueOnce(new Error('Gateway timeout'));
    api.getPage.mockResolvedValueOnce({ entries: [], total: 0 });
    renderAt('/admin?view=audit');
    expect(await screen.findByText("Couldn't load the audit trail")).toBeDefined();
    expect(screen.queryByText('No audit entries yet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByText('No audit entries yet')).toBeDefined();
  });
});
