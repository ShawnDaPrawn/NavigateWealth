/**
 * The two screens behind the fund library's list: approving new figures, and
 * adding them by hand.
 */
import { DataRouter } from '@/test/DataRouter';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import type { FundDraft } from '@/shared/funds/draft';
import type { Fund } from '@/shared/funds/fund';

const api = {
  list: vi.fn(),
  usage: vi.fn(),
  drafts: vi.fn(),
  pasteFigures: vi.fn(),
  approveDrafts: vi.fn(),
  dismissDraft: vi.fn(),
  setWebsite: vi.fn(),
  platforms: vi.fn(),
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
  onWebsite: false,
  updatedAt: '2026-11-01T00:00:00Z',
};

function draft(id: string, name: string, problems: string[] = []): FundDraft {
  const { id: _i, factSheetCheck: _c, archived: _a, onWebsite: _w, updatedAt: _u, ...input } = FUND;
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
    <DataRouter initialEntries={[`/admin?tab=funds${query}`]}>
      <FundsTab />
    </DataRouter>,
  );

beforeEach(() => {
  superAdmin = true;
  for (const mock of Object.values(api)) mock.mockReset();
  api.list.mockResolvedValue({ funds: [FUND], truncated: false });
  api.usage.mockResolvedValue({ counts: {} });
  api.platforms.mockResolvedValue({ links: [] });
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

describe('PasteFigures', () => {
  it('lists the funds that are due, and leaves out one already waiting', async () => {
    api.list.mockResolvedValue({
      funds: [FUND, { ...FUND, id: 'fund-d2', name: 'Satrix Top 40', isin: null }],
      truncated: false,
    });
    renderAt('&funds=paste');
    const request = () => screen.getByLabelText('Request for Claude or ChatGPT').textContent ?? '';
    expect(await screen.findByText('Lists 1 fund with a newer fact sheet due.')).toBeTruthy();
    await waitFor(() => expect(request()).toContain('Allan Gray Balanced'));
    expect(request()).not.toContain('Satrix');
    fireEvent.click(screen.getByRole('button', { name: 'List every fund' }));
    expect(request()).toContain('Satrix Top 40');
  });

  it('lists funds past the first page of a large library', async () => {
    api.list.mockResolvedValueOnce({ funds: [FUND], truncated: true }).mockResolvedValueOnce({
      funds: [{ ...FUND, id: 'z', name: 'Zeta Fund' }],
      truncated: false,
    });
    renderAt('&funds=paste');
    expect(await screen.findByText('Lists 2 funds with a newer fact sheet due.')).toBeTruthy();
    expect(api.list.mock.calls.map(([options]) => options.offset)).toEqual([0, 1]);
  });

  it('asks for a long list 50 funds at a time', async () => {
    const many = Array.from({ length: 120 }, (_, n) => ({
      ...FUND,
      id: `f${n}`,
      name: `Fund ${String(n).padStart(3, '0')}`,
    }));
    api.list.mockResolvedValue({ funds: many, truncated: false });
    renderAt('&funds=paste');
    const request = () => screen.getByLabelText('Request for Claude or ChatGPT').textContent ?? '';
    expect(
      await screen.findByText('Lists 1 to 50 of 120 funds with a newer fact sheet due.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next funds' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next funds' }));
    expect(
      screen.getByText('Lists 101 to 120 of 120 funds with a newer fact sheet due.'),
    ).toBeTruthy();
    expect(request()).toContain('Fund 119');
    expect(request()).not.toContain('Fund 099');
    expect(screen.queryByRole('button', { name: 'Next funds' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Previous funds' }));
    expect(request()).toContain('Fund 099');
  });

  it('sends the reply, keeps it while lines were refused, and says why', async () => {
    api.pasteFigures.mockResolvedValue({
      added: 1,
      refused: [{ line: 3, fund: 'Unknown Fund', reason: 'Not in the fund library.' }],
    });
    renderAt('&funds=paste');
    const box = (await screen.findByLabelText(
      'Reply from Claude or ChatGPT',
    )) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'isin, sheet_date' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check the figures' }));
    expect(await screen.findByText('1 fund has new figures to approve.')).toBeTruthy();
    expect(screen.getByText('Line 3, Unknown Fund.')).toBeTruthy();
    expect(box.value).toBe('isin, sheet_date');
    fireEvent.click(screen.getByRole('button', { name: 'Open monthly update' }));
    expect(await screen.findByRole('heading', { name: 'Monthly update' })).toBeTruthy();
  });
});

describe('WebsiteFunds', () => {
  const SHOWN = { ...FUND, id: 'f2', name: 'Satrix Top 40', onWebsite: true };
  const BARE = { ...FUND, id: 'f3', name: 'Old Fund', isin: null, manager: null };
  beforeEach(() => {
    api.list.mockResolvedValue({ funds: [FUND, SHOWN, BARE], truncated: false });
  });
  const box = (name: string) => screen.findByRole('checkbox', { name: new RegExp(name) });

  it('keeps what was ticked when a save stops halfway, and asks only for the rest', async () => {
    const other = { ...FUND, id: 'f3', name: 'Coronation Top 20' };
    api.list.mockResolvedValue({ funds: [FUND, other], truncated: false });
    api.setWebsite.mockImplementationOnce(async () => {
      // The first batch is on the website by the time the second fails.
      api.list.mockResolvedValue({
        funds: [{ ...FUND, onWebsite: true }, other],
        truncated: false,
      });
      throw new Error('The connection was lost');
    });
    renderAt('&funds=website');
    fireEvent.click(await screen.findByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    expect(await screen.findByText('The connection was lost')).toBeTruthy();
    api.setWebsite.mockResolvedValue({ added: 1, removed: 0, refused: [] });
    fireEvent.click(await screen.findByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(api.setWebsite).toHaveBeenCalledTimes(2));
    expect(api.setWebsite.mock.calls[1][0]).toEqual({ add: ['f3'], remove: [] });
  });

  it('takes no changes while a save runs, so none is lost with it', async () => {
    let finish = (_: unknown) => {};
    api.list.mockResolvedValue({
      funds: [FUND, { ...FUND, id: 'f3', name: 'Coronation Top 20' }],
      truncated: false,
    });
    api.setWebsite.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderAt('&funds=website');
    const box = (name: string) =>
      screen.getByRole<HTMLButtonElement>('checkbox', { name: `Show ${name} on the website` });
    fireEvent.click(await screen.findByLabelText(`Show ${FUND.name} on the website`));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(box('Coronation Top 20').disabled).toBe(true));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Select all' }).disabled).toBe(
      true,
    );
    finish({ added: 1, removed: 0, refused: [] });
    await waitFor(() => expect(box('Coronation Top 20').disabled).toBe(false));
  });

  it('asks before choices that are not saved are left', async () => {
    api.setWebsite.mockResolvedValue({ added: 1, removed: 0, refused: [] });
    renderAt('&funds=website');
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    fireEvent.click(await box(FUND.name));
    press('Fund library');
    expect(screen.getByRole('alertdialog').textContent).toContain('are not saved');
    press('Stay on Page');
    press('Save 1 change');
    expect(await screen.findByText('1 fund added.')).toBeTruthy();
    press('Fund library');
    expect(await screen.findByRole('button', { name: /Monthly update/ })).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('saves the funds added and removed together', async () => {
    api.setWebsite.mockResolvedValue({ added: 1, removed: 1, refused: [] });
    renderAt('&funds=website');
    expect(await screen.findByText('1 of 3 funds on Our Funds')).toBeTruthy();
    fireEvent.click(await box('Allan Gray Balanced'));
    fireEvent.click(await box('Satrix Top 40'));
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    expect(await screen.findByText('1 fund added. 1 fund removed.')).toBeTruthy();
    expect(api.setWebsite.mock.calls[0][0]).toEqual({ add: ['f1'], remove: ['f2'] });
  });

  it('selects every fund that is ready, and says what the others need', async () => {
    renderAt('&funds=website');
    fireEvent.click(await screen.findByRole('button', { name: 'Select all' }));
    expect((await box('Allan Gray Balanced')).getAttribute('aria-checked')).toBe('true');
    expect((await box('Old Fund')).getAttribute('aria-checked')).toBe('false');
    expect((await box('Old Fund')).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Needs asset manager')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Select all' })).toBeNull();
  });

  it('lets a fund without figures be shown, and says what they wait for', async () => {
    api.list.mockResolvedValue({ funds: [{ ...FUND, annualCost: null }], truncated: false });
    renderAt('&funds=website');
    expect(await screen.findByText(/No figures on the page until: annual cost/)).toBeTruthy();
    fireEvent.click(await box('Allan Gray Balanced'));
    expect(screen.getByRole('button', { name: 'Save 1 change' })).toBeTruthy();
  });

  it('selects only the funds found while searching, and keeps the other ticks', async () => {
    renderAt('&funds=website');
    fireEvent.click(await box('Satrix Top 40'));
    const search = screen.getByRole('textbox', { name: 'Search funds' });
    fireEvent.change(search, { target: { value: 'gray balanced' } });
    expect(screen.queryByRole('checkbox', { name: /Satrix/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Select 1 found' }));
    expect(screen.getByRole('button', { name: 'Save 2 changes' })).toBeTruthy();
    fireEvent.change(search, { target: { value: 'no such fund' } });
    expect(screen.getByText('No funds match your search.')).toBeTruthy();
  });

  it('keeps the ticks and says why when the save fails', async () => {
    api.setWebsite.mockRejectedValue(new Error('Super admin access required'));
    renderAt('&funds=website');
    fireEvent.click(await box('Allan Gray Balanced'));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    expect(await screen.findByText('Super admin access required')).toBeTruthy();
    expect((await box('Allan Gray Balanced')).getAttribute('aria-checked')).toBe('true');
  });

  it('shows another admin the list without the boxes', async () => {
    superAdmin = false;
    renderAt('&funds=website');
    expect(await screen.findByText(/on website/)).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Save|Select/ })).toBeNull();
  });
});
