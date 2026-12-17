/**
 * Statements read by AI (design PM-Inbox, PM-Review): uploaded from the
 * Inbox with whose they are, listed for what they are for, and reviewed with
 * the page each value was found on and what was held back.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';

const api = vi.hoisted(() => ({
  fetchIntegrationSyncRun: vi.fn(),
  publishIntegrationSyncRun: vi.fn(),
  fetchProviders: vi.fn(),
}));
const inbox = vi.hoisted(() => ({
  list: vi.fn(),
  reject: vi.fn(),
  uploadStatement: vi.fn(),
  statementLink: vi.fn(),
}));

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

import { InboxTab } from '../InboxTab';
import { resultText, whatArrived, type InboxItem } from '../inboxModel';
import type { IntegrationSyncRow, IntegrationSyncRun } from '../../types';

const item = (over: Partial<InboxItem> = {}): InboxItem => ({
  id: 's1',
  providerId: 'ag',
  providerName: 'Allan Gray',
  categoryId: 'retirement_pre',
  fileName: 'Nov statement.pdf',
  source: 'statement',
  state: 'waiting',
  createdAt: '2026-12-03T12:20:00.000Z',
  updatedAt: '2026-12-03T12:20:00.000Z',
  totalRows: 1,
  ready: 1,
  toCheck: 0,
  accepted: 0,
  policyNumber: 'AGRA678002',
  statementDate: '2026-11-30',
  ...over,
});

const row = (over: Partial<IntegrationSyncRow> = {}): IntegrationSyncRow => ({
  id: 'row1',
  rowNumber: 2,
  rawData: {},
  mappedData: {},
  policyNumber: 'AGRA678002',
  normalizedPolicyNumber: 'agra678002',
  matchMethod: 'policy_number',
  matchStatus: 'matched',
  publishStatus: 'pending',
  autoPublishEligible: false,
  validationErrors: [],
  warnings: [],
  diffs: [{ fieldId: 'cv', fieldName: 'Current Value', oldValue: 1262040, newValue: 1284300 }],
  clientId: 'c1',
  policyId: 'pol1',
  ...over,
});

const run = (over: Partial<IntegrationSyncRun> = {}): IntegrationSyncRun => ({
  id: 's1',
  providerId: 'ag',
  providerName: 'Allan Gray',
  categoryId: 'retirement_pre',
  fileName: 'Nov statement.pdf',
  source: 'statement',
  status: 'staged',
  createdAt: '2026-12-03T12:20:00.000Z',
  updatedAt: '2026-12-03T12:20:00.000Z',
  mappingVersion: 'v1',
  autoPublish: false,
  summary: {} as IntegrationSyncRun['summary'],
  rows: [row()],
  statement: {
    storageKey: 'statements/ag/s1.pdf',
    statementDate: '2026-11-30',
    model: 'gpt-test',
    readings: { cv: { page: 1, confidence: 0.95 } },
    held: [{ fieldId: 'ra', fieldName: 'Retirement Age', value: '55', page: 2, confidence: 0.4 }],
  },
  ...over,
});

function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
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

beforeEach(() => {
  vi.clearAllMocks();
  inbox.list.mockImplementation(async (view: string) => ({
    items: view === 'waiting' ? [item()] : [],
    truncated: false,
    waitingCount: 1,
    waitingByProvider: { ag: 1 },
  }));
  api.fetchProviders.mockResolvedValue([
    { id: 'ag', name: 'Allan Gray', categoryIds: ['retirement_planning', 'retirement_pre'] },
    { id: 'dl', name: 'Discovery', categoryIds: ['risk_planning'] },
  ]);
  api.fetchIntegrationSyncRun.mockResolvedValue(run());
});

describe('Statements in the Inbox', () => {
  it('says what a statement is for, or that its policy was not found', () => {
    expect(whatArrived(item())).toEqual({
      title: 'Statement for Pre-retirement AGRA678002',
      detail: 'Nov statement.pdf, dated 30 Nov 2026',
    });
    const lost = item({ ready: 0, toCheck: 1, policyNumber: 'NOPE1' });
    expect(whatArrived(lost)).toEqual({
      title: 'Statement “Nov statement.pdf”',
      detail: 'No Allan Gray policy with number NOPE1',
    });
    expect(resultText(lost)).toBe('Needs a policy');
    expect(whatArrived(item({ ready: 0, toCheck: 1, policyNumber: undefined })).detail).toBe(
      'No policy number found on it',
    );
  });

  it('uploads a statement with its provider and product, then opens what was read', async () => {
    inbox.uploadStatement.mockResolvedValue('s9');
    renderAt('/?module=product-management&tab=inbox');
    fireEvent.click(await screen.findByRole('button', { name: 'Upload statements' }));
    const dialog = await screen.findByRole('dialog');
    const read = within(dialog).getByRole('button', { name: 'Read statement' });
    expect((read as HTMLButtonElement).disabled).toBe(true);

    await waitFor(() =>
      expect(within(dialog).getAllByRole('option', { name: 'Allan Gray' }).length).toBe(1),
    );
    fireEvent.change(within(dialog).getByLabelText('Provider'), { target: { value: 'ag' } });
    // A heading over products is not a product of its own.
    const products = within(dialog)
      .getAllByRole('option')
      .map((option) => option.textContent)
      .filter((text) => text !== 'Allan Gray' && text !== 'Discovery');
    expect(products).toEqual(['Choose a provider', 'Choose a product', 'Pre-retirement']);
    fireEvent.change(within(dialog).getByLabelText('Product'), {
      target: { value: 'retirement_pre' },
    });
    const file = new File(['%PDF-1.7'], 'Nov statement.pdf', { type: 'application/pdf' });
    fireEvent.change(within(dialog).getByLabelText(/Statement \(PDF/), {
      target: { files: [file] },
    });
    fireEvent.click(read);

    await waitFor(() =>
      expect(inbox.uploadStatement).toHaveBeenCalledWith(file, 'ag', 'retirement_pre'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toBe(
        '?module=product-management&tab=inbox&view=waiting&run=s9',
      ),
    );
  });

  it('shows the server’s reason when a statement cannot be read', async () => {
    inbox.uploadStatement.mockRejectedValue(
      new Error('The statement could not be read. Try again in a minute.'),
    );
    renderAt('/?tab=inbox');
    fireEvent.click(await screen.findByRole('button', { name: 'Upload statements' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => within(dialog).getByRole('option', { name: 'Allan Gray' }));
    fireEvent.change(within(dialog).getByLabelText('Provider'), { target: { value: 'ag' } });
    fireEvent.change(within(dialog).getByLabelText('Product'), {
      target: { value: 'retirement_pre' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Statement \(PDF/), {
      target: { files: [new File(['%PDF'], 'a.pdf')] },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Read statement' }));
    expect(
      await within(dialog).findByText('The statement could not be read. Try again in a minute.'),
    ).toBeTruthy();
  });

  it('reviews a statement: page found on, held back readings and the statement itself', async () => {
    let giveLink: (url: string) => void = () => undefined;
    inbox.statementLink.mockReturnValue(new Promise<string>((resolve) => (giveLink = resolve)));
    const tab = { opener: {}, closed: false, close: vi.fn(), location: { replace: vi.fn() } };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    renderAt('/?tab=inbox&run=s1');
    expect(
      await screen.findByRole('heading', { name: 'Statement for Pre-retirement AGRA678002' }),
    ).toBeTruthy();
    expect(
      screen.getByText(/^Allan Gray, dated 30 Nov 2026, uploaded .+ and read by AI$/),
    ).toBeTruthy();
    expect(screen.getByText('Page 1')).toBeTruthy();
    const held = screen.getByRole('region', { name: 'Read with low confidence: 1' });
    expect(within(held).getByText('Retirement Age')).toBeTruthy();
    expect(within(held).getByText('Page 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept changes to 1 policy' })).toBeTruthy();

    // The tab opens on the click, before the link arrives, so Safari does not block it.
    fireEvent.click(screen.getByRole('button', { name: 'Open statement' }));
    expect(open).toHaveBeenCalledWith('', '_blank');
    expect(tab.opener).toBeNull();
    giveLink('https://storage.test/s1');
    await waitFor(() =>
      expect(tab.location.replace).toHaveBeenCalledWith('https://storage.test/s1'),
    );
    open.mockRestore();
  });

  it('keeps a matched statement with only held back readings waiting, to reject once checked', async () => {
    api.fetchIntegrationSyncRun.mockResolvedValue(run({ rows: [row({ diffs: [] })] }));
    renderAt('/?tab=inbox&run=s1');
    expect(
      await screen.findByRole('heading', { name: 'Statement for Pre-retirement AGRA678002' }),
    ).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Read with low confidence: 1' })).toBeTruthy();
    expect(
      screen.getByText(
        'Nothing read with confidence differs from the policy. Check what was held back, then reject it to close it.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Accept changes/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
  });

  it('offers only Reject for a statement whose policy was not found', async () => {
    api.fetchIntegrationSyncRun.mockResolvedValue(
      run({
        rows: [
          row({
            policyNumber: 'NOPE1',
            matchStatus: 'unmatched',
            diffs: [],
            publishStatus: 'held',
            policyId: undefined,
          }),
        ],
      }),
    );
    renderAt('/?tab=inbox&run=s1');
    expect(
      await screen.findByRole('heading', { name: 'Statement “Nov statement.pdf”' }),
    ).toBeTruthy();
    expect(screen.getByText(/No policy has this number/)).toBeTruthy();
    expect(screen.getByText('The statement was not matched to a policy.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Accept changes/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
  });

  it('shows the funds read, as they are in the fund library, against the funds on record', async () => {
    const statementFund = {
      contribution: null,
      page: 3,
      confidence: 0.95,
    };
    api.fetchIntegrationSyncRun.mockResolvedValue(
      run({
        rows: [
          row({
            diffs: [
              {
                fieldId: 'funds',
                fieldName: 'Funds',
                oldValue: {
                  asAt: '2026-08-31',
                  holdings: [
                    {
                      fundId: 'f1',
                      name: 'Allan Gray Balanced Fund',
                      value: 757224,
                      contribution: 60,
                    },
                  ],
                },
                newValue: {
                  asAt: '2026-11-30',
                  holdings: [
                    {
                      fundId: 'f1',
                      name: 'Allan Gray Balanced Fund',
                      value: 770580,
                      contribution: 60,
                    },
                    { fundId: 'f2', name: 'AG-Orbis Feeder', value: 128430, contribution: 40 },
                  ],
                },
              },
            ],
          }),
        ],
        statement: {
          ...run().statement!,
          held: [],
          fundsHeld: false,
          funds: [
            {
              ...statementFund,
              printed: 'Allan Gray Balanced Fund A',
              fundId: 'f1',
              libraryName: 'Allan Gray Balanced Fund',
              match: 'same_name',
              matchConfidence: null,
              value: 770580,
            },
            {
              ...statementFund,
              printed: 'AG-Orbis Glb Bal Fdr A',
              fundId: 'f2',
              libraryName: 'AG-Orbis Feeder',
              match: 'matched',
              matchConfidence: 0.96,
              value: 128430,
            },
            {
              ...statementFund,
              printed: 'Cash',
              fundId: null,
              libraryName: null,
              match: 'not_in_library',
              matchConfidence: null,
              value: 0,
            },
          ],
        },
      }),
    );
    renderAt('/?tab=inbox&run=s1');
    const funds = await screen.findByRole('region', { name: /^Funds/ });
    expect(within(funds).getByText('Values at 30 Nov 2026')).toBeTruthy();
    expect(within(funds).getByText('Allan Gray Balanced Fund')).toBeTruthy();
    expect(
      within(funds).getByText('Statement says “Allan Gray Balanced Fund A”, page 3'),
    ).toBeTruthy();
    expect(within(funds).getByText('Same name')).toBeTruthy();
    expect(within(funds).getByText('Matched, 96% sure')).toBeTruthy();
    expect(within(funds).getByText('Not in the fund library')).toBeTruthy();
    expect(within(funds).getByText('R757,224 → R770,580')).toBeTruthy();
    expect(within(funds).getByText('85.7%')).toBeTruthy();
    expect(within(funds).getByText('3 funds')).toBeTruthy();
    // The change itself reads as each fund with its amounts, not as JSON.
    expect(
      screen.getByText(
        'Allan Gray Balanced Fund R770,580.00, 60% of contributions; AG-Orbis Feeder R128,430.00, 40% of contributions (at 30 Nov 2026)',
      ),
    ).toBeTruthy();
  });

  it('says when an unsure fund held the funds back', async () => {
    api.fetchIntegrationSyncRun.mockResolvedValue(
      run({
        statement: {
          ...run().statement!,
          fundsHeld: true,
          funds: [
            {
              printed: 'Blurry Fund',
              fundId: null,
              libraryName: null,
              match: 'not_in_library',
              matchConfidence: null,
              value: null,
              contribution: null,
              page: null,
              confidence: 0.3,
            },
          ],
        },
      }),
    );
    renderAt('/?tab=inbox&run=s1');
    const funds = await screen.findByRole('region', { name: /^Funds/ });
    expect(
      within(funds).getByText(/Not proposed: a fund was read with low confidence/),
    ).toBeTruthy();
    expect(within(funds).getByText('Statement says “Blurry Fund”')).toBeTruthy();
  });
});
