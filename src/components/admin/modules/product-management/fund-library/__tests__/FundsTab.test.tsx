/**
 * The monthly update behind the fund library's list: approving new figures.
 */
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import type { FundDraft } from '@/shared/funds/draft';
import type { Fund } from '@/shared/funds/fund';

const api = {
  list: vi.fn(),
  usage: vi.fn(),
  drafts: vi.fn(),
  approveDrafts: vi.fn(),
  dismissDraft: vi.fn(),
};
let superAdmin = true;

vi.mock('@/utils/funds/fundsApi', () => ({
  fundsApi: new Proxy({}, { get: (_t, key: string) => (arg: unknown) => api[key as 'list'](arg) }),
}));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: superAdmin }),
}));

import { FundsTab } from '../FundsTab';

const FUND: Fund = {
  id: 'f1',
  name: 'Allan Gray Balanced',
  manager: 'Allan Gray',
  asisaCategory: null,
  isin: 'ZAE000001012',
  shareClass: 'A',
  currency: 'ZAR',
  inceptionDate: null,
  mix: { equity: 60, bonds: 20, property: 3, cash: 9, other: 8 },
  offshore: 28,
  annualCost: 1.4,
  factSheetDate: '2020-10-31',
  factSheetUrl: 'https://example.com/oct.pdf',
  returns: { y1: 12, y3: 10, y5: null, y10: null, si: 14 },
  factSheetCheck: null,
  archived: false,
  updatedAt: '2026-11-01T00:00:00Z',
};

function draft(id: string, name: string, problems: string[] = []): FundDraft {
  const { id: _i, factSheetCheck: _c, archived: _a, updatedAt: _u, ...input } = FUND;
  return {
    id,
    fund: { ...FUND, id: `fund-${id}`, name },
    input: {
      ...input,
      name,
      factSheetDate: '2020-11-30',
      returns: { ...input.returns, y1: 14.2 },
    },
    problems,
    source: 'sheet',
    linkWas: FUND.factSheetUrl,
    createdAt: '2020-12-16T00:00:00Z',
  };
}

const renderAt = (query: string) =>
  renderWithQueryClient(
    <MemoryRouter initialEntries={[`/admin?tab=funds${query}`]}>
      <FundsTab />
    </MemoryRouter>,
  );

beforeEach(() => {
  superAdmin = true;
  for (const mock of Object.values(api)) mock.mockReset();
  api.list.mockResolvedValue({ funds: [FUND], truncated: false });
  api.usage.mockResolvedValue({ counts: {} });
  api.drafts.mockResolvedValue({
    drafts: [
      draft('d1', 'Allan Gray Balanced'),
      draft('d2', 'Satrix Top 40', ['The annual cost moved from 0.4% to 2.1%.']),
    ],
  });
});

describe('MonthlyUpdate', () => {
  it('opens from the library and goes back to it', async () => {
    renderAt('');
    fireEvent.click(await screen.findByRole('button', { name: 'Monthly update (2)' }));
    expect(await screen.findByText('1 fund ready, 1 to check')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fund library' }));
    expect(await screen.findByLabelText('Search funds')).toBeTruthy();
  });

  it('shows each new figure beside the one it replaces', async () => {
    renderAt('&funds=update');
    const table = await screen.findByRole('table', { name: 'Ready' });
    expect(within(table).getByText('14.2%')).toBeTruthy();
    expect(within(table).getByText('was 12%')).toBeTruthy();
    // A figure that did not move says nothing about the old one.
    expect(within(table).queryByText('was 10%')).toBeNull();
  });

  it('approves the ready figures together, never the ones to check', async () => {
    api.approveDrafts.mockResolvedValue({
      approved: ['d1'],
      refused: [{ id: 'd9', fund: 'Old Fund', reason: 'The fund was archived.' }],
    });
    renderAt('&funds=update');
    fireEvent.click(await screen.findByRole('button', { name: 'Approve 1 fund' }));
    expect(await screen.findByText('New figures are live for 1 fund.')).toBeTruthy();
    expect(api.approveDrafts).toHaveBeenCalledWith(['d1']);
    expect(screen.getByText('The fund was archived.')).toBeTruthy();
  });

  it('decides odd figures one at a time, with the reason beside them', async () => {
    api.approveDrafts.mockResolvedValue({ approved: ['d2'], refused: [] });
    api.dismissDraft.mockRejectedValue(new Error('These figures are no longer waiting'));
    renderAt('&funds=update');
    expect(await screen.findByText('The annual cost moved from 0.4% to 2.1%.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use new figures for Satrix Top 40' }));
    await waitFor(() => expect(api.approveDrafts).toHaveBeenCalledWith(['d2']));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Keep current figures for Satrix Top 40' }),
    );
    expect(await screen.findByText('These figures are no longer waiting')).toBeTruthy();
  });

  it('shows another admin the figures without the buttons', async () => {
    superAdmin = false;
    renderAt('&funds=update');
    expect(await screen.findByText('Waiting for the super admin.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve|Keep|Use new/ })).toBeNull();
  });

  it('says when nothing is waiting', async () => {
    api.drafts.mockResolvedValue({ drafts: [] });
    renderAt('&funds=update');
    expect(await screen.findByText('No new figures are waiting.')).toBeTruthy();
  });
});
