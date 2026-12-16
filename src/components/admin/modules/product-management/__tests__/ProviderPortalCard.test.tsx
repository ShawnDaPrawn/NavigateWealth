/**
 * The "Portal agent" card on a provider's page (design PM-Provider): the
 * sign-in, which products the agent reads and how its runs start, and how the
 * last run went. Its buttons open the provider's integration page.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  fetchPortalConnections: vi.fn(),
  fetchLatestPortalJob: vi.fn(),
  fetchPortalJobHistory: vi.fn(),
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

import { ProviderPortalCard } from '../components/ProviderPortalCard';
import {
  latestRun,
  listText,
  portalAgentView,
  runDetail,
  signInBeingTested,
} from '../providerPortal';
import type { ProviderProductRow } from '../providerPage';
import type { PortalProviderConnection, PortalSyncJob } from '../types';

function row(categoryId: string, label: string, source: ProviderProductRow['source']) {
  return {
    categoryId,
    label,
    policies: 3,
    source,
    when: '',
    lastArrived: null,
    lastFailed: false,
  } satisfies ProviderProductRow;
}

const rows = [
  row('retirement_pre', 'Pre-retirement', 'portal'),
  row('investments_voluntary', 'Voluntary investments', 'portal'),
  row('employee_benefits_retirement', 'Employee benefits (retirement)', 'spreadsheet'),
];

const connected: PortalProviderConnection = {
  providerId: 'ag',
  providerName: 'Allan Gray',
  state: 'connected',
  categoryId: 'retirement_pre',
  credentialProfileId: 'default',
  loginUrl: 'https://portal.example',
  hasCredentials: true,
  lastCheckedAt: '2026-12-01T08:00:00Z',
};

function job(partial: Partial<PortalSyncJob>): PortalSyncJob {
  return {
    id: 'job',
    providerId: 'ag',
    providerName: 'Allan Gray',
    categoryId: 'retirement_pre',
    status: 'staged',
    flowId: 'flow',
    credentialProfileId: 'default',
    createdAt: '2026-12-10T06:00:00Z',
    updatedAt: '2026-12-10T06:12:00Z',
    ...partial,
  };
}

function renderCard(onOpen = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ProviderPortalCard providerId="ag" rows={rows} onOpen={onOpen} />
    </QueryClientProvider>,
  );
  return onOpen;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchPortalConnections.mockResolvedValue([connected]);
  api.fetchLatestPortalJob.mockResolvedValue(null);
  api.fetchPortalJobHistory.mockResolvedValue([]);
});

describe('the portal agent model', () => {
  it('joins product names as a sentence', () => {
    expect(listText(['A'])).toBe('A');
    expect(listText(['A', 'B'])).toBe('A and B');
    expect(listText(['A', 'B', 'C'])).toBe('A, B and C');
  });

  it('takes the newest run that read policies, leaving sign-in tests out', () => {
    const older = job({ id: 'older', completedAt: '2026-12-01T06:00:00Z' });
    const newer = job({ id: 'newer', completedAt: '2026-12-09T06:00:00Z' });
    const test = job({ id: 'test', connectionTest: true, completedAt: '2026-12-12T06:00:00Z' });
    expect(latestRun([older, null, test, newer, undefined])?.id).toBe('newer');
    expect(latestRun([test, null])).toBeNull();
  });

  it('finds the last run in the history when a sign-in test has moved the latest job', () => {
    const test = job({ id: 'test', connectionTest: true, completedAt: '2026-12-12T06:00:00Z' });
    const view = portalAgentView({
      connection: connected,
      rows,
      jobs: [test, null, null],
      history: [
        [{ ...test }, job({ id: 'run', completedAt: '2026-12-09T06:12:00Z', extractedRows: 38 })],
      ],
      now: new Date('2026-12-16T08:00:00Z'),
    });
    expect(view.lastRun).toMatchObject({ when: '9 Dec 2026', detail: '38 policies read' });
  });

  it('reads the sign-in again only while it is being tested', () => {
    expect(signInBeingTested([{ ...connected, state: 'testing' }], 'ag')).toBe(true);
    expect(signInBeingTested([connected], 'ag')).toBe(false);
    expect(signInBeingTested([{ ...connected, providerId: 'other', state: 'testing' }], 'ag')).toBe(
      false,
    );
    expect(signInBeingTested(undefined, 'ag')).toBe(false);
  });

  it('says what a run did', () => {
    expect(runDetail(job({ extractedRows: 38, queueSummary: summary(41, 38, 3) }))).toBe(
      '38 policies read, 3 could not be read',
    );
    expect(runDetail(job({ extractedRows: 1 }))).toBe('1 policy read');
    expect(runDetail(job({ status: 'failed', error: 'Password expired' }))).toBe(
      'Failed: Password expired',
    );
    expect(runDetail(job({ status: 'running' }))).toBe('Running now');
    expect(runDetail(job({ status: 'cancelled' }))).toBe('Stopped before it finished');
    expect(runDetail(job({}))).toBe('Finished');
  });

  it('names the products the agent reads, and says runs are started by hand', () => {
    const view = portalAgentView({ connection: connected, rows, jobs: [] });
    expect(view.runs).toBe(
      'Started by hand, for Pre-retirement and Voluntary investments. No schedule is set up yet.',
    );
    const all = portalAgentView({ connection: connected, rows: rows.slice(0, 2), jobs: [] });
    expect(all.runs).toBe('Started by hand, for all 2 products. No schedule is set up yet.');
    const none = portalAgentView({ connection: connected, rows: rows.slice(2), jobs: [] });
    expect(none.runs).toBe('Started by hand. No product takes its data from the portal yet.');
  });

  it('offers a run only once the sign-in works, and to follow one in flight', () => {
    expect(portalAgentView({ connection: connected, rows, jobs: [] }).canRun).toBe(true);
    const failed = portalAgentView({
      connection: { ...connected, state: 'failed', message: 'Wrong password' },
      rows,
      jobs: [],
    });
    expect(failed.canRun).toBe(false);
    expect(failed.signIn).toBe('Wrong password');
    expect(failed.signInAction).toBe('Change sign-in');
    const unset = portalAgentView({
      connection: { ...connected, state: 'no_credentials' },
      rows,
      jobs: [],
    });
    expect(unset.signInAction).toBe('Set up sign-in');

    const running = portalAgentView({
      connection: connected,
      rows,
      jobs: [null, job({ status: 'extracting', categoryId: 'investments_voluntary' })],
    });
    expect(running.running).toBe(true);
    expect(running.canRun).toBe(false);
    expect(running.runCategoryId).toBe('investments_voluntary');
  });
});

describe('ProviderPortalCard', () => {
  it('shows the sign-in, the runs and the last run', async () => {
    api.fetchLatestPortalJob.mockImplementation(async (_p: string, categoryId: string) =>
      categoryId === 'retirement_pre'
        ? job({ completedAt: '2026-11-23T06:12:00Z', extractedRows: 38 })
        : null,
    );
    renderCard();
    expect(await screen.findByText('Connected')).toBeTruthy();
    expect(screen.getByText('Last signed in successfully: 1 Dec 2026.')).toBeTruthy();
    expect(
      screen.getByText(
        'Started by hand, for Pre-retirement and Voluntary investments. No schedule is set up yet.',
      ),
    ).toBeTruthy();
    expect(await screen.findByText('38 policies read')).toBeTruthy();
    expect(screen.getByText('23 Nov 2026')).toBeTruthy();
    // Each product's latest run is read.
    expect(api.fetchLatestPortalJob).toHaveBeenCalledTimes(3);
  });

  it('shows the run before a sign-in test, read from the job history', async () => {
    api.fetchLatestPortalJob.mockImplementation(async (_p: string, categoryId: string) =>
      categoryId === 'retirement_pre'
        ? job({ id: 'test', connectionTest: true, completedAt: '2026-12-12T06:00:00Z' })
        : null,
    );
    api.fetchPortalJobHistory.mockImplementation(async (_p: string, categoryId: string) =>
      categoryId === 'retirement_pre'
        ? [job({ id: 'run', completedAt: '2026-11-23T06:12:00Z', extractedRows: 12 })]
        : [],
    );
    renderCard();
    expect(await screen.findByText('12 policies read')).toBeTruthy();
    expect(screen.queryByText('No run yet')).toBeNull();
    expect(api.fetchPortalJobHistory).toHaveBeenCalledWith('ag', 'retirement_pre');
  });

  it('opens the integration page to change the sign-in or start a run', async () => {
    const onOpen = renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Change sign-in' }));
    expect(onOpen).toHaveBeenLastCalledWith('setup');
    fireEvent.click(screen.getByRole('button', { name: 'Start a run' }));
    expect(onOpen).toHaveBeenLastCalledWith('portal', 'retirement_pre');
    expect(screen.getByText('No run yet')).toBeTruthy();
  });

  it('cannot start a run while the sign-in is failing', async () => {
    api.fetchPortalConnections.mockResolvedValue([
      { ...connected, state: 'failed', message: 'Account locked' },
    ]);
    renderCard();
    expect(await screen.findByText('Sign-in failed')).toBeTruthy();
    expect(screen.getByText('Account locked')).toBeTruthy();
    const run = screen.getByRole('button', { name: 'Start a run' }) as HTMLButtonElement;
    expect(run.disabled).toBe(true);
  });

  it('says when the provider has no portal sign-in', async () => {
    api.fetchPortalConnections.mockResolvedValue([]);
    const onOpen = renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up sign-in' }));
    expect(onOpen).toHaveBeenLastCalledWith('setup');
    expect(screen.getByText(/No portal sign-in is set up for this provider/)).toBeTruthy();
    expect(api.fetchLatestPortalJob).not.toHaveBeenCalled();
  });

  it('says when the sign-in could not be loaded', async () => {
    api.fetchPortalConnections.mockRejectedValue(new Error('offline'));
    renderCard();
    expect(
      await screen.findByText(
        'The portal sign-in could not be loaded. Reload the page to try again.',
      ),
    ).toBeTruthy();
    // Not mistaken for a provider without a portal.
    expect(screen.queryByText(/No portal sign-in is set up/)).toBeNull();
  });
});

function summary(total: number, completed: number, failed: number) {
  return { total, queued: 0, inProgress: 0, completed, failed, skipped: 0 };
}
