/**
 * The Inbox: what arrived, by view, and one run under review with its two
 * decisions. Accepting publishes only the ticked policies; rejecting sets the
 * run aside after a second click and returns to the list.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';

const api = vi.hoisted(() => ({
  fetchIntegrationSyncRun: vi.fn(),
  publishIntegrationSyncRun: vi.fn(),
  // "Upload statements" lists the providers (Statements.test.tsx).
  fetchProviders: vi.fn(async () => []),
}));
const inbox = vi.hoisted(() => ({ list: vi.fn(), reject: vi.fn() }));

vi.mock('../../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api')>();
  return {
    ...actual,
    productManagementApi: new Proxy(actual.productManagementApi, {
      get: (target, key: string) =>
        key in api ? api[key as keyof typeof api] : target[key as keyof typeof target],
    }),
  };
});
vi.mock('../inboxApi', () => ({ inboxApi: inbox }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock('../ReadingAccuracy', () => ({ ReadingAccuracy: () => <p>reading accuracy body</p> }));

import { toast } from 'sonner';
import { InboxTab } from '../InboxTab';
import { checkReason, resultText, valueText, type InboxItem } from '../inboxModel';
import type { IntegrationSyncRow, IntegrationSyncRun } from '../../types';

const item = (over: Partial<InboxItem> = {}): InboxItem => ({
  id: 'r1',
  providerId: 'ag',
  providerName: 'Allan Gray',
  categoryId: 'retirement_post',
  fileName: 'portal.json',
  source: 'portal',
  state: 'waiting',
  createdAt: '2026-04-20T06:12:00.000Z',
  updatedAt: '2026-04-20T06:12:00.000Z',
  totalRows: 38,
  ready: 35,
  toCheck: 3,
  accepted: 0,
  ...over,
});

const row = (id: string, over: Partial<IntegrationSyncRow> = {}): IntegrationSyncRow => ({
  id,
  rowNumber: 1,
  rawData: {},
  mappedData: {},
  policyNumber: id.toUpperCase(),
  normalizedPolicyNumber: id,
  matchMethod: 'policy_number',
  matchStatus: 'matched',
  publishStatus: 'pending',
  autoPublishEligible: false,
  validationErrors: [],
  warnings: [],
  diffs: [{ fieldId: 'value', fieldName: 'Current value', oldValue: 1000, newValue: 1250 }],
  clientId: 'c1',
  policyId: `pol-${id}`,
  ...over,
});

const run = (over: Partial<IntegrationSyncRun> = {}): IntegrationSyncRun => ({
  id: 'r1',
  providerId: 'ag',
  providerName: 'Allan Gray',
  categoryId: 'retirement_post',
  fileName: 'portal.json',
  source: 'portal',
  status: 'staged',
  createdAt: '2026-04-20T06:12:00.000Z',
  updatedAt: '2026-04-20T06:12:00.000Z',
  mappingVersion: 'v1',
  autoPublish: false,
  summary: {} as IntegrationSyncRun['summary'],
  rows: [
    row('pa'),
    row('pb'),
    row('pc', {
      matchStatus: 'unmatched',
      diffs: [],
      policyId: undefined,
      validationErrors: ['Policy number not on record'],
    }),
    row('pd', { diffs: [] }),
  ],
  ...over,
});

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.search}</output>;
}

function renderAt(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <InboxTab />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const where = () => screen.getByTestId('where').textContent;

beforeEach(() => {
  vi.clearAllMocks();
  inbox.list.mockImplementation(async (view: string) => ({
    items: view === 'waiting' ? [item()] : [],
    truncated: false,
    waitingCount: 1,
  }));
  api.fetchIntegrationSyncRun.mockResolvedValue(run());
});

describe('Inbox list', () => {
  it('lists what is waiting, with what is ready and what to check', async () => {
    renderAt('/?tab=inbox');
    expect(await screen.findByText('35 ready, 3 to check')).toBeTruthy();
    expect(screen.getAllByText('Allan Gray').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Portal agent').length).toBe(1);
    expect(screen.getByRole('button', { name: /^Waiting/, pressed: true }).textContent).toBe(
      'Waiting1',
    );
  });

  it('opens a run for review from its row', async () => {
    renderAt('/?module=product-management&tab=inbox');
    fireEvent.click(
      await screen.findByRole('button', { name: /^Review Portal run from Allan Gray/ }),
    );
    expect(where()).toBe('?module=product-management&tab=inbox&view=waiting&run=r1');
    expect(await screen.findByRole('heading', { name: 'Portal run from Allan Gray' })).toBeTruthy();
  });

  it('shows each view, and says when one is empty', async () => {
    renderAt('/?tab=inbox');
    await screen.findByText('35 ready, 3 to check');
    fireEvent.click(screen.getByRole('button', { name: 'Rejected' }));
    expect(await screen.findByText('Nothing has been rejected.')).toBeTruthy();
    expect(inbox.list).toHaveBeenCalledWith('rejected');
    expect(where()).toBe('?tab=inbox&view=rejected');
  });

  it('shows reading accuracy as the last view, keeping the waiting count', async () => {
    renderAt('/?tab=inbox');
    await screen.findByText('35 ready, 3 to check');
    fireEvent.click(screen.getByRole('button', { name: 'Reading accuracy' }));
    expect(await screen.findByText('reading accuracy body')).toBeTruthy();
    expect(where()).toBe('?tab=inbox&view=accuracy');
    expect(screen.getByRole('button', { name: /^Waiting/ }).textContent).toBe('Waiting1');
  });

  it('offers a retry when the inbox cannot load', async () => {
    inbox.list.mockRejectedValue(new Error('boom'));
    renderAt('/?tab=inbox');
    expect(await screen.findByText('Unable to load the inbox')).toBeTruthy();
  });
});

describe('Inbox review', () => {
  it('shows each policy change, the rows to check and the unchanged count', async () => {
    renderAt('/?tab=inbox&run=r1');
    const changes = await screen.findByRole('region', { name: 'Changes to 2 policies' });
    expect(within(changes).getByText('PA')).toBeTruthy();
    expect(within(changes).getAllByText(/^1\s?250$/).length).toBe(2);
    expect(
      screen.getByText('No policy with this number: Policy number not on record'),
    ).toBeTruthy();
    expect(screen.getByText('1 policy read and unchanged.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept changes to 2 policies' })).toBeTruthy();
  });

  it('accepts only the ticked policies', async () => {
    const published = run({ rows: [row('pa', { publishStatus: 'published' }), row('pb')] });
    api.publishIntegrationSyncRun.mockImplementation(async () => {
      api.fetchIntegrationSyncRun.mockResolvedValue(published);
      return published;
    });
    renderAt('/?tab=inbox&run=r1');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Accept the changes to PB' }));
    fireEvent.click(screen.getByRole('button', { name: 'Accept changes to 1 policy' }));
    await waitFor(() =>
      expect(api.publishIntegrationSyncRun).toHaveBeenCalledWith('r1', 'ag', 'retirement_post', [
        'pa',
      ]),
    );
    expect(
      await screen.findByText('Changes to 1 policy accepted and written to the policies.'),
    ).toBeTruthy();
  });

  it('says so when a policy changed in the meantime and its change was not written', async () => {
    api.publishIntegrationSyncRun.mockResolvedValue(
      run({ rows: [row('pa', { publishStatus: 'published' }), row('pb')] }),
    );
    renderAt('/?tab=inbox&run=r1');
    fireEvent.click(await screen.findByRole('button', { name: 'Accept changes to 2 policies' }));
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(
        '1 change accepted, 1 not written. Those policies changed after this was read: check the new figures, then accept again.',
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('rejects after a second click, then returns to the list', async () => {
    inbox.reject.mockResolvedValue(item({ state: 'rejected' }));
    renderAt('/?module=product-management&tab=inbox&view=waiting&run=r1');
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    expect(
      screen.getByText('Reject all of it? Nothing in it will be written to a policy.'),
    ).toBeTruthy();
    expect(inbox.reject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(inbox.reject).toHaveBeenCalledWith('r1'));
    await waitFor(() => expect(where()).toBe('?module=product-management&tab=inbox&view=waiting'));
  });

  it('shows a rejected run without the decisions', async () => {
    api.fetchIntegrationSyncRun.mockResolvedValue(
      run({ status: 'rejected', rejectedAt: '2026-04-21T09:00:00.000Z' }),
    );
    renderAt('/?tab=inbox&run=r1');
    expect(await screen.findByText(/Nothing in it was written to a policy\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  });
});

describe('A run accepted in part, then rejected', () => {
  it('keeps saying what was accepted', async () => {
    const base = run();
    api.fetchIntegrationSyncRun.mockResolvedValue(
      run({
        status: 'rejected',
        rejectedAt: '2026-04-21T09:00:00.000Z',
        rows: [{ ...base.rows[0], publishStatus: 'published' }, ...base.rows.slice(1)],
      }),
    );
    renderAt('/?tab=inbox&run=r1');
    expect(
      await screen.findByText(/The changes accepted before then stay on the policies/),
    ).toBeTruthy();
    expect(
      screen.getByText('Changes to 1 policy accepted and written to the policies.'),
    ).toBeTruthy();
  });
});

describe('inboxModel', () => {
  it('words the result for each state', () => {
    expect(resultText(item())).toBe('35 ready, 3 to check');
    expect(resultText(item({ toCheck: 0, ready: 1 }))).toBe('1 ready');
    expect(resultText(item({ state: 'accepted', accepted: 1, toCheck: 0 }))).toBe(
      '1 change accepted',
    );
    expect(resultText(item({ state: 'no_changes', toCheck: 0 }))).toBe('Nothing changed');
    expect(resultText(item({ state: 'rejected' }))).toBe('Rejected');
  });

  it('says why a row needs checking, and shows empty values as a dash', () => {
    expect(checkReason(row('x', { matchStatus: 'duplicate' }))).toBe(
      'More than one policy has this number',
    );
    expect(valueText(null)).toBe('–');
    expect(valueText('Active')).toBe('Active');
  });

  it('shows each fund with its value and contribution, so a changed amount is visible', () => {
    const before = {
      asAt: '2026-10-31',
      holdings: [{ fundId: 'f1', name: 'Balanced Fund', value: 120000, contribution: 60 }],
    };
    const after = {
      asAt: '2026-10-31',
      holdings: [{ fundId: 'f1', name: 'Balanced Fund', value: 95000, contribution: 40 }],
    };
    expect(valueText(before)).not.toBe(valueText(after));
    expect(valueText(after)).toContain('R95,000.00');
    expect(valueText(after)).toContain('31 Oct 2026');
    expect(valueText(after)).toContain('40% of contributions');
    expect(valueText(after)).toContain('Balanced Fund');
    expect(valueText({ asAt: null, holdings: [] })).toBe('No funds');
  });
});
