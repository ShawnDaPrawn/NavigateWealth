/**
 * The fund library screen: the list as the library holds it, search, the
 * "out of date" marker, and adding and editing a fund through the form.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import type { Fund } from '@/shared/funds/fund';

const list = vi.fn();
const create = vi.fn();
const update = vi.fn();

vi.mock('@/utils/funds/fundsApi', async () => {
  const actual =
    await vi.importActual<typeof import('@/utils/funds/fundsApi')>('@/utils/funds/fundsApi');
  return {
    ...actual,
    fundsApi: {
      list: (...args: unknown[]) => list(...args),
      create: (...args: unknown[]) => create(...args),
      update: (...args: unknown[]) => update(...args),
    },
  };
});

vi.mock('../../../../layout/page', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../../../../layout/page');
  return { ...actual, useBreadcrumbTrail: () => undefined };
});

import { FundsApiError } from '@/utils/funds/fundsApi';
import { FundLibraryTab } from '../FundLibraryTab';
import { factSheetLabel, pct } from '../fundFormat';

function fund(overrides: Partial<Fund>): Fund {
  return {
    id: 'f1',
    name: 'Allan Gray Balanced',
    manager: 'Allan Gray',
    asisaCategory: 'SA Multi-Asset High Equity',
    mix: { equity: 62, bonds: 18, property: 3, cash: 9, other: 8 },
    offshore: 29,
    annualCost: 1.42,
    factSheetDate: new Date().toISOString().slice(0, 10),
    archived: false,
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
  }),
  fund({ id: 'f3', name: 'Old Income Fund', archived: true }),
];

beforeEach(() => {
  list.mockReset().mockResolvedValue({ funds: LIBRARY, truncated: false });
  create.mockReset();
  update.mockReset();
});

describe('FundLibraryTab', () => {
  it('lists the funds in use, with their mix, cost and fact sheet', async () => {
    renderWithQueryClient(<FundLibraryTab />);
    expect(await screen.findByText('Allan Gray Balanced')).toBeTruthy();
    expect(screen.getByText('Satrix Top 40')).toBeTruthy();
    expect(screen.queryByText('Old Income Fund')).toBeNull();
    expect(screen.getByText('2 funds · 1 out of date')).toBeTruthy();
    expect(screen.getByText('Jun 2025, out of date')).toBeTruthy();
    expect(screen.getAllByText('1.42%').length).toBeGreaterThan(0);
    expect(list).toHaveBeenCalledWith({ includeArchived: true });
  });

  it('searches name, manager and category, and shows archived funds on request', async () => {
    renderWithQueryClient(<FundLibraryTab />);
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

  it('says what to do when the library is empty', async () => {
    list.mockResolvedValue({ funds: [], truncated: false });
    renderWithQueryClient(<FundLibraryTab />);
    expect(await screen.findByText('No funds in the library yet')).toBeTruthy();
  });

  it('adds a fund, refusing asset classes that do not add up first', async () => {
    create.mockResolvedValue({ fund: fund({ id: 'f9', name: 'Ninety One Equity' }) });
    renderWithQueryClient(<FundLibraryTab />);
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
    renderWithQueryClient(<FundLibraryTab />);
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
    renderWithQueryClient(<FundLibraryTab />);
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
});
