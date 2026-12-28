/** "Download PDF" of a client's overview: what is asked for, what is saved, and what is said. */
import { act, renderHook } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient } from '@/test/utils';
import { APIError } from '@/utils/errorUtils';
import type { Client } from '../../types';
import { useOverviewReport } from '../clientOverview/useOverviewReport';

const { get, post, save, error } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  save: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@/utils/api/client', () => ({ api: { get, post } }));
vi.mock('@/utils/platform/saveFile', () => ({ saveFile: save }));
vi.mock('sonner', () => ({ toast: { error } }));

const client = {
  id: 'c1',
  firstName: 'Maya',
  lastName: 'Nkosi',
  email: 'maya@example.test',
  idNumber: '1234567890123',
  createdAt: '2026-01-01',
} as Client;

type Overview = Parameters<typeof useOverviewReport>[1];

const overview = (over: object = {}) =>
  ({
    actionItems: [],
    allPolicies: [],
    assetAllocationData: { assets: [], retirementValue: 0, investmentValue: 0 },
    cashflowData: { grossIncome: 0, netIncome: 0, netIncomeEstimated: false, debtPayments: 0 },
    categoryKPIs: [],
    documentChecklist: [],
    fnaStatuses: [{ key: 'risk', name: 'Risk Planning FNA', status: 'published' }],
    gapAnalysis: [],
    insuranceCoverageItems: [],
    kpiValues: [],
    p: {},
    loadError: null,
    ...over,
  }) as unknown as Overview;

function open(first: Overview = overview()) {
  const queryClient = makeTestQueryClient();
  return renderHook(({ shown }) => useOverviewReport(client, shown), {
    initialProps: { shown: first },
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

const press = (view: ReturnType<typeof open>) => act(() => view.result.current.download());
const said = () => error.mock.calls.map(([title, { description }]) => `${title}: ${description}`);

beforeEach(() => {
  vi.clearAllMocks();
  get.mockResolvedValue({ snapshots: [] });
  post.mockImplementation(async () => new Response('%PDF-1.4'));
});

describe('useOverviewReport', () => {
  it('sends the figures without the ID number, and saves the file under the client’s name', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T22:30:00Z') });
    get.mockResolvedValue({
      snapshots: [
        { date: '2026-03-01', netWorth: 50, totalAssets: 60, totalLiabilities: 10, by: 'x' },
      ],
    });
    try {
      await press(open());
    } finally {
      vi.useRealTimers();
    }
    const [address, sent] = post.mock.calls[0];
    expect(address).toBe('/reporting/client-overview-pdf');
    expect(JSON.stringify(sent)).not.toContain(client.idNumber);
    expect(sent.netWorthHistory).toEqual([
      { date: '2026-03-01', netWorth: 50, totalAssets: 60, totalLiabilities: 10 },
    ]);
    const [file, name] = save.mock.calls[0];
    await expect(file.text()).resolves.toBe('%PDF-1.4');
    // Half past midnight on the 29th in South Africa.
    expect(name).toBe('Navigate_Wealth_Report_Nkosi_Maya_2026-12-29.pdf');
    expect(error).not.toHaveBeenCalled();
  });

  it('is made without the net worth history when that cannot be read', async () => {
    get.mockRejectedValue(new Error('offline'));
    await press(open());
    expect(post.mock.calls[0][1].netWorthHistory).toBeUndefined();
    expect(save).toHaveBeenCalledOnce();
  });

  it.each([
    ['the policies', { loadError: new Error('offline') }],
    ['one needs analysis', { fnaStatuses: [{ key: 'risk', name: 'Risk', status: 'error' }] }],
  ])('is not made when %s could not be read, and says so', async (_what, failed) => {
    // It said nothing, and the report read "Not Started" for every analysis.
    await press(open(overview(failed)));
    expect(post).not.toHaveBeenCalled();
    expect(said()).toEqual([
      expect.stringContaining('Not all of this client’s figures could be loaded'),
    ]);
  });

  it('says why the server refused', async () => {
    post.mockRejectedValue(new APIError('Report unavailable', 503));
    const view = open();
    await press(view);
    expect(said()).toEqual(['The PDF was not made: Report unavailable']);
    expect(save).not.toHaveBeenCalled();
    expect(view.result.current.making).toBe(false);
  });

  it('asks to try again when the connection was lost, not to check what went through', async () => {
    post.mockRejectedValue(
      new APIError('The connection dropped. This may have gone through, so check.', 0),
    );
    await press(open());
    expect(said()).toEqual(['The PDF was not made: The connection was lost. Please try again.']);
  });

  it('keeps the function the page header holds, and reads the figures at the press', async () => {
    const view = open(overview({ totalAllPremiums: 100 }));
    const held = view.result.current.download;
    view.rerender({ shown: overview({ totalAllPremiums: 250 }) });
    expect(view.result.current.download).toBe(held);
    await act(() => held());
    expect(post.mock.calls[0][1].financials.totalAllPremiums).toBe(250);
  });
});
