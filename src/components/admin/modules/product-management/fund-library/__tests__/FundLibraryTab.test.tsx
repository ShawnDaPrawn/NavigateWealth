/**
 * The fund library screen: the list as the library holds it, search, the
 * "out of date" marker, how many policies hold each fund, and adding and editing a fund through the form.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import type { Fund } from '@/shared/funds/fund';

const list = vi.fn();
const create = vi.fn();
const update = vi.fn();
const usage = vi.fn();
const readFactSheet = vi.fn();
const drafts = vi.fn();
const platforms = vi.fn();
const openUpdate = vi.fn();

vi.mock('@/utils/funds/fundsApi', async () => {
  const actual =
    await vi.importActual<typeof import('@/utils/funds/fundsApi')>('@/utils/funds/fundsApi');
  return {
    ...actual,
    fundsApi: {
      list: (...args: unknown[]) => list(...args),
      create: (...args: unknown[]) => create(...args),
      update: (...args: unknown[]) => update(...args),
      usage: () => usage(),
      drafts: () => drafts(),
      platforms: () => platforms(),
      readFactSheet: (...args: unknown[]) => readFactSheet(...args),
    },
  };
});

vi.mock('../../../../layout/page', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../../../../layout/page');
  return { ...actual, useBreadcrumbTrail: () => undefined };
});

import { FundsApiError } from '@/utils/funds/fundsApi';
import { FundLibraryTab } from '../FundLibraryTab';
import { checkLabel, costPct, factSheetLabel, pct } from '../fundFormat';

function fund(overrides: Partial<Fund>): Fund {
  return {
    id: 'f1',
    name: 'Allan Gray Balanced',
    manager: 'Allan Gray',
    asisaCategory: 'SA Multi-Asset High Equity',
    isin: null,
    shareClass: null,
    currency: 'ZAR',
    inceptionDate: null,
    mix: { equity: 62, bonds: 18, property: 3, cash: 9, other: 8 },
    offshore: 29,
    annualCost: 1.42,
    factSheetDate: new Date().toISOString().slice(0, 10),
    factSheetUrl: 'https://www.allangray.co.za/fact-sheets/balanced.pdf',
    returns: { y1: 14.2, y3: 11.8, y5: 9.6, y10: null, si: null },
    factSheetCheck: null,
    archived: false,
    onWebsite: false,
    updatedAt: '2026-12-13T00:00:00Z',
    ...overrides,
  };
}

const LIBRARY = [
  fund({}),
  fund({
    id: 'f2',
    name: 'Satrix Top 40',
    manager: 'Satrix',
    asisaCategory: 'SA Equity General',
    factSheetDate: '2025-06-30',
    factSheetUrl: null,
    returns: { y1: -3.5, y3: null, y5: null, y10: null, si: null },
  }),
  fund({ id: 'f3', name: 'Old Income Fund', archived: true }),
];

beforeEach(() => {
  list.mockReset().mockResolvedValue({ funds: LIBRARY, truncated: false });
  create.mockReset();
  update.mockReset();
  usage.mockReset().mockResolvedValue({ counts: { f1: 14 } });
  readFactSheet.mockReset();
  drafts.mockReset().mockResolvedValue({ drafts: [] });
  platforms.mockReset().mockResolvedValue({ links: [] });
  openUpdate.mockReset();
});

describe('FundLibraryTab', () => {
  it('lists the funds in use, with their mix, cost and fact sheet', async () => {
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    expect(await screen.findByText('Allan Gray Balanced')).toBeTruthy();
    expect(screen.getByText('Satrix Top 40')).toBeTruthy();
    expect(screen.queryByText('Old Income Fund')).toBeNull();
    expect(screen.getByText('2 funds · 1 out of date')).toBeTruthy();
    expect(screen.getByText('Jun 2025, out of date')).toBeTruthy();
    expect(screen.getAllByText('1.42%').length).toBeGreaterThan(0);
    expect(list).toHaveBeenCalledWith({ includeArchived: true, offset: 0 });
  });

  it('shows each fund’s one-year return and links its fact sheet', async () => {
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    expect(screen.getByText('14.2%')).toBeTruthy();
    expect(screen.getByText('-3.5%')).toBeTruthy();
    const link = screen.getByRole('link', { name: /Fact sheet for Allan Gray Balanced/ });
    expect(link.getAttribute('href')).toBe('https://www.allangray.co.za/fact-sheets/balanced.pdf');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    // A fund with no link shows its date as text.
    expect(screen.queryByRole('link', { name: /Fact sheet for Satrix Top 40/ })).toBeNull();
  });

  it('saves the fact sheet link and the returns, refusing a link that is not https', async () => {
    update.mockResolvedValue({ fund: fund({}) });
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Allan Gray Balanced' }));
    const dialog = await screen.findByRole('dialog');

    expect((within(dialog).getByLabelText('1 year') as HTMLInputElement).value).toBe('14.2');
    fireEvent.change(within(dialog).getByLabelText('Fact sheet link'), {
      target: { value: 'http://example.com/sheet.pdf' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save fund' }));
    expect(await within(dialog).findByText('A secure web link (https://)')).toBeTruthy();
    expect(update).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Fact sheet link'), {
      target: { value: 'https://example.com/sheet.pdf' },
    });
    fireEvent.change(within(dialog).getByLabelText('3 years'), { target: { value: '-2.25' } });
    fireEvent.change(within(dialog).getByLabelText('10 years'), { target: { value: '8' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save fund' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1]).toMatchObject({
      factSheetUrl: 'https://example.com/sheet.pdf',
      returns: { y1: 14.2, y3: -2.25, y5: 9.6, y10: 8, si: null },
    });
  });

  it('fills the form from the fund’s fact sheet, for the admin to check and save', async () => {
    const sheetFund = fund({});
    readFactSheet.mockResolvedValue({
      reading: {},
      sourceUrl: sheetFund.factSheetUrl,
      problems: [],
      notes: ['The asset mix was not changed.'],
      input: {
        ...sheetFund,
        mix: { equity: 64, bonds: 16, property: 3, cash: 9, other: 8 },
        annualCost: 1.38,
        factSheetDate: '2026-11-30',
        returns: { y1: 15.1, y3: 12, y5: 9.9, y10: 10.4, si: null },
      },
    });
    update.mockResolvedValue({ fund: sheetFund });
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Allan Gray Balanced' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Read from fact sheet' }));
    expect(
      await within(dialog).findByText(
        'Filled from the fact sheet dated 30 Nov 2026. Check the figures, then save.',
      ),
    ).toBeTruthy();
    expect(readFactSheet).toHaveBeenCalledWith('f1');
    expect(within(dialog).getByText('The asset mix was not changed.')).toBeTruthy();
    expect((within(dialog).getByLabelText('Equity') as HTMLInputElement).value).toBe('64');
    expect((within(dialog).getByLabelText('10 years') as HTMLInputElement).value).toBe('10.4');
    expect(update).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save fund' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1]).toMatchObject({
      annualCost: 1.38,
      factSheetDate: '2026-11-30',
      returns: { y1: 15.1, y10: 10.4, si: null },
    });
  });

  it('drops a fact sheet reading that comes back after the form moved to another fund', async () => {
    let answer: (value: unknown) => void = () => {};
    readFactSheet.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Allan Gray Balanced' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Read from fact sheet' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Edit Satrix Top 40' }));
    dialog = await screen.findByRole('dialog');
    answer({
      reading: {},
      sourceUrl: fund({}).factSheetUrl,
      problems: [],
      input: { ...fund({}), mix: { equity: 64, bonds: 16, property: 3, cash: 9, other: 8 } },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((within(dialog).getByLabelText('Equity') as HTMLInputElement).value).toBe('62');
    expect(within(dialog).queryByText(/Filled from the fact sheet/)).toBeNull();
  });

  it('keeps what was typed while the fact sheet was being read', async () => {
    let answer: (value: unknown) => void = () => {};
    readFactSheet.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Allan Gray Balanced' }));
    const dialog = await screen.findByRole('dialog');
    const field = (name: string) => within(dialog).getByLabelText<HTMLInputElement>(name);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Read from fact sheet' }));
    fireEvent.change(field('Annual cost (TIC)'), { target: { value: '0.95' } });
    answer({
      reading: {},
      sourceUrl: fund({}).factSheetUrl,
      problems: [],
      input: {
        ...fund({}),
        annualCost: 1.38,
        mix: { equity: 64, bonds: 16, property: 3, cash: 9, other: 8 },
      },
    });
    await within(dialog).findByText(/Filled from the fact sheet/);
    expect([field('Annual cost (TIC)').value, field('Equity').value]).toEqual(['0.95', '64']);
  });

  it('says why a fact sheet’s figures were not used, and changes nothing', async () => {
    readFactSheet.mockResolvedValue({
      reading: {},
      sourceUrl: 'x',
      input: null,
      problems: ['The fact sheet is for “Allan Gray Equity Fund”, not this fund.'],
    });
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Allan Gray Balanced' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Read from fact sheet' }));
    expect(
      await within(dialog).findByText(
        'The fact sheet is for “Allan Gray Equity Fund”, not this fund.',
      ),
    ).toBeTruthy();
    expect((within(dialog).getByLabelText('Equity') as HTMLInputElement).value).toBe('62');
    // A global paragraph style outranks a size inherited from the note, so the
    // lead-in sets its own size like the form's other notes (browser check).
    const leadIn = within(dialog).getByText(
      'The fact sheet was read, but its figures were not used:',
    );
    expect(leadIn.className).toContain('text-xs');
  });

  it('shows why a fact sheet could not be read', async () => {
    readFactSheet.mockRejectedValue(
      new FundsApiError('The site answered 404 Not Found.', 422, 'FACT_SHEET_UNREADABLE'),
    );
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Allan Gray Balanced' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Read from fact sheet' }));
    expect(await within(dialog).findByText('The site answered 404 Not Found.')).toBeTruthy();
  });

  it('reads only a saved link, and offers nothing for a fund without one', async () => {
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Allan Gray Balanced' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Fact sheet link'), {
      target: { value: 'https://example.com/new.pdf' },
    });
    const button = within(dialog).getByRole('button', { name: 'Read from fact sheet' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).getByText('Save the new link first.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Edit Satrix Top 40' }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Read from fact sheet' })).toBeNull();
  });

  it('shows what the monthly check last did, and counts the funds it left for an admin', async () => {
    list.mockResolvedValue({
      funds: [
        fund({
          factSheetCheck: {
            at: '2026-12-16T01:47:00.000Z',
            result: 'updated',
            note: 'Saved the figures from the fact sheet dated 30 Nov 2026.',
          },
        }),
        fund({
          id: 'f2',
          name: 'Satrix Top 40',
          factSheetCheck: {
            at: '2026-12-16T02:47:00.000Z',
            result: 'held',
            note: 'Left for an admin to check: The annual cost moved from 1.4% to 2.1%.',
          },
        }),
        fund({
          id: 'f3',
          name: 'FR Best Blend Balanced Fund',
          factSheetCheck: {
            at: '2026-12-16T03:47:00.000Z',
            result: 'link_only',
            note: 'Linked, not read.',
          },
        }),
      ],
      truncated: false,
    });
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    expect(await screen.findByText('Updated 16 Dec 2026')).toBeTruthy();
    const held = screen.getByText('Held for you, 16 Dec 2026');
    expect(held.className).toContain('text-amber-800');
    // Nothing to follow up on a sheet that is only linked.
    expect(screen.getByText('Link only').className).not.toContain('text-amber-800');
    expect(screen.getByText('3 funds · 1 to check')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Satrix Top 40' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        'Monthly check, 16 Dec 2026: Left for an admin to check: The annual cost moved from 1.4% to 2.1%.',
      ),
    ).toBeTruthy();
  });

  it('counts the policies that hold each fund, and shows a dash while it cannot', async () => {
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    const balanced = (await screen.findByText('Allan Gray Balanced')).closest('tr')!;
    await waitFor(() => expect(within(balanced).getByText('14')).toBeTruthy());
    const satrix = screen.getByText('Satrix Top 40').closest('tr')!;
    expect(within(satrix).getByText('0')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Policies' })).toBeTruthy();
  });

  it('still lists the library when the policy counts cannot be read', async () => {
    usage.mockRejectedValue(new FundsApiError('Admin access required', 403, 'FORBIDDEN_ADMIN'));
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    const balanced = (await screen.findByText('Allan Gray Balanced')).closest('tr')!;
    await waitFor(() => expect(usage).toHaveBeenCalled());
    expect(within(balanced).getByText('–')).toBeTruthy();
  });

  it('searches name, manager and category, and shows archived funds on request', async () => {
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.change(screen.getByLabelText('Search funds'), {
      target: { value: 'equity general' },
    });
    expect(screen.queryByText('Allan Gray Balanced')).toBeNull();
    expect(screen.getByText('Satrix Top 40')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search funds'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show archived (1)' }));
    expect(screen.getByText('Old Income Fund')).toBeTruthy();
  });

  it('shows the ISIN, the currency and the asset mix, and finds a fund by its ISIN', async () => {
    list.mockResolvedValue({
      funds: [
        fund({ isin: 'ZAE000001012', shareClass: 'A' }),
        fund({ id: 'f2', name: 'iShares Developed World', manager: 'iShares', currency: 'USD' }),
      ],
      truncated: false,
    });
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    expect(await screen.findByText('ZAE000001012, class A')).toBeTruthy();
    expect(screen.getByText('SA Multi-Asset High Equity, rand')).toBeTruthy();
    expect(screen.getByText('SA Multi-Asset High Equity, US dollar')).toBeTruthy();
    // A manager with no bundled logo is written out.
    expect(screen.getByText('iShares')).toBeTruthy();
    expect(
      screen.getAllByRole('img', {
        name: 'Equity 62%, Bonds 18%, Property 3%, Cash 9%, Other 8%, held offshore 29%',
      }),
    ).toHaveLength(2);

    fireEvent.change(screen.getByLabelText('Search funds'), { target: { value: 'zae000001012' } });
    expect(screen.getByText('Allan Gray Balanced')).toBeTruthy();
    expect(screen.queryByText('iShares Developed World')).toBeNull();
  });

  it('saves the ISIN and since-inception return, and names a duplicate ISIN on its field', async () => {
    update.mockRejectedValueOnce(
      new FundsApiError('A fund with this ISIN is already in the library', 409, 'DUPLICATE_ISIN'),
    );
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Allan Gray Balanced' }));
    const dialog = await screen.findByRole('dialog');
    const type = (label: string, value: string) =>
      fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
    type('ISIN', 'ZAE000001012');
    type('Share class', 'A');
    type('Since inception', '14.1');
    type('Inception date', '1999-10-01');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save fund' }));
    expect(
      await within(dialog).findByText('Another fund in the library already has this ISIN'),
    ).toBeTruthy();
    expect(update.mock.calls[0][1]).toMatchObject({
      isin: 'ZAE000001012',
      shareClass: 'A',
      currency: 'ZAR',
      inceptionDate: '1999-10-01',
      returns: { si: 14.1 },
    });
  });

  it('counts the figures waiting on the way into the monthly update', async () => {
    drafts.mockResolvedValue({ drafts: [{ id: 'd1' }, { id: 'd2' }] });
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Monthly update (2)' }));
    expect(openUpdate).toHaveBeenCalledTimes(1);
  });

  it('says what to do when the library is empty', async () => {
    list.mockResolvedValue({ funds: [], truncated: false });
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    expect(await screen.findByText('No funds in the library yet')).toBeTruthy();
  });

  it('adds a fund, refusing asset classes that do not add up first', async () => {
    create.mockResolvedValue({ fund: fund({ id: 'f9', name: 'Ninety One Equity' }) });
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Add fund' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Fund name'), {
      target: { value: 'Ninety One Equity' },
    });
    fireEvent.change(within(dialog).getByLabelText('Equity'), { target: { value: '90' } });
    fireEvent.change(within(dialog).getByLabelText('Cash'), { target: { value: '20' } });
    expect(within(dialog).getByText('Adds up to 110%.')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add fund' }));
    expect(
      await within(dialog).findByText('The asset classes add up to 110%, not 100%'),
    ).toBeTruthy();
    expect(create).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Cash'), { target: { value: '10' } });
    fireEvent.change(within(dialog).getByLabelText('Annual cost (TIC)'), {
      target: { value: '1.15' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add fund' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({
      name: 'Ninety One Equity',
      mix: { equity: 90, bonds: null, property: null, cash: 10, other: null },
      annualCost: 1.15,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('edits a fund, and names a duplicate on the name field', async () => {
    update.mockRejectedValueOnce(
      new FundsApiError('A fund with this name is already in the library', 409, 'DUPLICATE_FUND'),
    );
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Allan Gray Balanced' }));

    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText('Fund name') as HTMLInputElement).value).toBe(
      'Allan Gray Balanced',
    );
    fireEvent.change(within(dialog).getByLabelText('Fund name'), {
      target: { value: 'Satrix Top 40' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save fund' }));
    expect(
      await within(dialog).findByText('Another fund in the library already has this name'),
    ).toBeTruthy();
    expect(update).toHaveBeenCalledWith(
      'f1',
      expect.objectContaining({ name: 'Satrix Top 40' }),
      false,
    );
  });

  it('archives a fund from its form', async () => {
    update.mockResolvedValue({ fund: fund({ archived: true }) });
    renderWithQueryClient(
      <FundLibraryTab onOpenUpdate={openUpdate} onOpenWebsite={vi.fn()} onOpenPlatform={vi.fn()} />,
    );
    await screen.findByText('Allan Gray Balanced');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Allan Gray Balanced' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        'f1',
        expect.objectContaining({ name: 'Allan Gray Balanced' }),
        true,
      ),
    );
  });
});

describe('formatting', () => {
  it('writes fact sheet months and percentages plainly', () => {
    expect(factSheetLabel('2026-09-30')).toBe('Sep 2026');
    expect(factSheetLabel(null)).toBe('No fact sheet');
    expect(pct(62)).toBe('62%');
    expect(pct(62.56)).toBe('62.6%');
    expect(pct(1.425, 3)).toBe('1.425%');
    expect(pct(null)).toBe('—');
  });

  it('writes what the monthly check did in a few words', () => {
    const at = '2026-12-16T01:47:00.000Z';
    expect(checkLabel({ at, result: 'updated', note: '' })).toBe('Updated 16 Dec 2026');
    expect(checkLabel({ at, result: 'current', note: '' })).toBe('Checked 16 Dec 2026');
    expect(checkLabel({ at, result: 'held', note: '' })).toBe('Held for you, 16 Dec 2026');
    expect(checkLabel({ at, result: 'failed', note: '' })).toBe('Could not read it, 16 Dec 2026');
    expect(checkLabel(null)).toBe('');
  });

  it('writes an annual cost with two decimals, so the column lines up', () => {
    expect(costPct(1.2)).toBe('1.20%');
    expect(costPct(1.48)).toBe('1.48%');
    expect(costPct(1.425)).toBe('1.425%');
    expect(costPct(0)).toBe('0.00%');
    expect(costPct(null)).toBe('—');
  });
});
