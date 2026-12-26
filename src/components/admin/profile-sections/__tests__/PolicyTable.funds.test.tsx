/**
 * Funds on a policy schedule (owner-approved design, 2026-12-13): one row per
 * fund with its share, value, new contributions and cost, and the asset mix
 * looked through the funds from the fund library.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@/test/utils';
import type { Fund } from '@/shared/funds/fund';

const library = new Map<string, Fund>();
const lookup = { isLoading: false, failed: false };
vi.mock('../useFundLookup', () => ({
  // A library that could not be read has no funds, as in the real hook.
  useFundLookup: () => ({
    active: lookup.failed ? [] : [...library.values()],
    byId: lookup.failed ? new Map() : library,
    isLoading: lookup.isLoading,
    failed: lookup.failed,
  }),
}));

import { PolicyTable, type PolicyRecord, type SchemaField } from '../PolicyTable';
import { formatFieldValue } from '../policyTables';

function fund(
  id: string,
  name: string,
  category: string,
  mix: [number, number, number, number, number],
  offshore: number,
  cost: number,
): Fund {
  return {
    id,
    name,
    manager: null,
    asisaCategory: category,
    isin: null,
    shareClass: null,
    currency: 'ZAR',
    inceptionDate: null,
    mix: { equity: mix[0], bonds: mix[1], property: mix[2], cash: mix[3], other: mix[4] },
    offshore,
    annualCost: cost,
    factSheetDate: '2026-09-30',
    factSheetUrl: null,
    returns: { y1: null, y3: null, y5: null, y10: null, si: null },
    factSheetCheck: null,
    archived: false,
    onWebsite: false,
    updatedAt: '2026-12-13T00:00:00Z',
  };
}

library.set(
  'bal',
  fund(
    'bal',
    'Allan Gray Balanced Fund',
    'SA Multi-Asset High Equity',
    [60, 20, 5, 10, 5],
    30,
    1.5,
  ),
);
library.set(
  'eq',
  fund('eq', 'Allan Gray Equity Fund', 'SA Equity General', [100, 0, 0, 0, 0], 0, 1.0),
);

const structure: SchemaField[] = [
  { id: 'num', name: 'Policy Number', type: 'text' },
  { id: 'value', name: 'Current Value', type: 'currency' },
  { id: 'funds', name: 'Funds', type: 'fund_table' },
  { id: 'notes', name: 'Notes', type: 'long_text' },
];

function renderSchedule(policies: PolicyRecord[]) {
  return render(
    <PolicyTable
      title=""
      policies={policies}
      structure={structure}
      onEdit={vi.fn()}
      onArchive={vi.fn()}
      onDelete={vi.fn()}
      formatFieldValue={formatFieldValue}
    />,
  );
}

const policy = (funds: unknown): PolicyRecord => ({
  id: 'ut',
  categoryId: 'investments_voluntary',
  providerName: 'Allan Gray',
  data: { num: 'AGUT1', value: 1_000_000, funds },
});

describe('funds on the schedule', () => {
  it('lists each fund with its share, value, contributions and cost, and the totals', () => {
    renderSchedule([
      policy({
        asAt: '2026-11-30',
        holdings: [
          { fundId: 'bal', name: 'Allan Gray Balanced Fund', value: 750000, contribution: 60 },
          { fundId: 'eq', name: 'Allan Gray Equity Fund', value: 250000, contribution: 40 },
        ],
      }),
    ]);
    const band = screen.getByRole('region', { name: 'Funds' });
    expect(within(band).getByText('Values at 30 Nov 2026')).toBeTruthy();
    const rows = within(band)
      .getAllByRole('row')
      .map((row) => row.textContent);
    expect(rows).toEqual([
      'FundShare of policyValueNew contributionsAnnual cost',
      'Allan Gray Balanced FundSA Multi-Asset High Equity75%R750,00060%1.50%',
      'Allan Gray Equity FundSA Equity General25%R250,00040%1.00%',
      '2 funds100%R1,000,000100%1.38%',
    ]);
    // The mix, looked through the funds, weighted by value.
    expect(within(band).getByText('Asset mix, looking through the funds')).toBeTruthy();
    expect(within(band).getByRole('img', { name: 'Equity 70.0%' })).toBeTruthy();
    expect(within(band).getByRole('img', { name: 'Offshore 22.5%' })).toBeTruthy();
    expect(within(band).queryByText(/Covers/)).toBeNull();
  });

  it('shows units and the unit price when they were captured', () => {
    renderSchedule([
      policy({
        asAt: '2026-11-30',
        holdings: [
          {
            fundId: 'bal',
            name: 'Allan Gray Balanced Fund',
            value: 750000,
            contribution: 100,
            units: 1234.5678,
            unitPrice: 18.4521,
          },
        ],
      }),
    ]);
    const band = screen.getByRole('region', { name: 'Funds' });
    const rows = within(band)
      .getAllByRole('row')
      .map((row) => row.textContent);
    expect(rows[0]).toBe('FundShare of policyUnitsUnit priceValueNew contributionsAnnual cost');
    expect(rows[1]).toBe(
      'Allan Gray Balanced FundSA Multi-Asset High Equity100%1,234.5678R18.4521R750,000100%1.50%',
    );
  });

  it('is not a line of the details, and shows nothing when the policy holds no funds', () => {
    renderSchedule([policy('')]);
    expect(screen.queryByRole('region', { name: 'Funds' })).toBeNull();
    expect(screen.queryByText('Funds')).toBeNull();
  });

  it('lists a fund the library does not hold, and says how much the mix covers', () => {
    renderSchedule([
      policy({
        asAt: null,
        holdings: [
          { fundId: 'bal', name: 'Allan Gray Balanced Fund', value: 500000, contribution: null },
          { fundId: null, name: 'Private Share Portfolio', value: 500000, contribution: null },
        ],
      }),
    ]);
    const band = screen.getByRole('region', { name: 'Funds' });
    expect(within(band).getByText('Not in the fund library')).toBeTruthy();
    expect(within(band).getByText(/Covers 50% of the value/)).toBeTruthy();
    expect(within(band).getByRole('img', { name: 'Equity 60.0%' })).toBeTruthy();
  });

  it('says the library could not be read, rather than that the funds are not in it', () => {
    lookup.failed = true;
    try {
      renderSchedule([
        policy({
          asAt: null,
          holdings: [
            { fundId: 'gone', name: 'Allan Gray Balanced Fund', value: 500000, contribution: null },
          ],
        }),
      ]);
      const band = screen.getByRole('region', { name: 'Funds' });
      expect(within(band).getByText('Allan Gray Balanced Fund')).toBeTruthy();
      expect(within(band).queryByText('Not in the fund library')).toBeNull();
      expect(
        within(band).getByText(
          'The fund library could not be loaded, so the asset mix and costs are not shown.',
        ),
      ).toBeTruthy();
    } finally {
      lookup.failed = false;
    }
  });

  it('asks for values before it can show a mix', () => {
    renderSchedule([
      policy({
        asAt: null,
        holdings: [
          { fundId: 'bal', name: 'Allan Gray Balanced Fund', value: null, contribution: 100 },
        ],
      }),
    ]);
    expect(screen.getByText('Add each fund’s value to see the asset mix.')).toBeTruthy();
  });
});

describe('where a group of policies is invested', () => {
  const second = (funds: unknown, archived = false): PolicyRecord => ({
    id: 'tfsa',
    categoryId: 'investments_voluntary',
    providerName: 'Allan Gray',
    archived,
    data: { num: 'AGTF2', value: 500_000, funds },
  });
  const first = policy({
    asAt: '2026-11-30',
    holdings: [
      { fundId: 'bal', name: 'Allan Gray Balanced Fund', value: 750000, contribution: 60 },
      { fundId: 'eq', name: 'Allan Gray Equity Fund', value: 250000, contribution: 40 },
    ],
  });

  it('adds up the funds of the active policies, with the weighted cost and the mix', () => {
    renderSchedule([
      first,
      second({
        asAt: '2026-11-30',
        holdings: [{ fundId: 'eq', name: 'Allan Gray Equity Fund', value: 500000 }],
      }),
    ]);
    const block = screen.getByRole('region', { name: 'Where this money is invested' });
    expect(within(block).getByText('R1,500,000 in 2 funds, values at 30 Nov 2026')).toBeTruthy();
    expect(within(block).getByText('By fund, across 2 policies')).toBeTruthy();
    // (750,000 x 1.5% + 750,000 x 1.0%) / 1,500,000
    expect(within(block).getByText('Weighted annual cost 1.25%')).toBeTruthy();
    const rows = within(block)
      .getAllByRole('listitem')
      .map((row) => row.textContent);
    expect(rows).toEqual([
      'Allan Gray Balanced FundSA Multi-Asset High Equity50%R750,000',
      'Allan Gray Equity FundSA Equity General50%R750,000',
    ]);
    // Equity: (750,000 x 60 + 750,000 x 100) / 1,500,000
    expect(within(block).getByRole('img', { name: 'Equity 80.0%' })).toBeTruthy();
    // Each policy keeps its own band as well.
    expect(screen.getAllByRole('region', { name: 'Funds' })).toHaveLength(2);
  });

  it('is left out when only one policy holds funds', () => {
    renderSchedule([first, second('')]);
    expect(screen.queryByRole('region', { name: 'Where this money is invested' })).toBeNull();
  });

  it('says the library could not be read, rather than that the funds are not in it', () => {
    lookup.failed = true;
    try {
      renderSchedule([
        first,
        second({ asAt: null, holdings: [{ fundId: 'eq', name: 'Equity', value: 500000 }] }),
      ]);
      const block = screen.getByRole('region', { name: 'Where this money is invested' });
      expect(within(block).queryByText('Not in the fund library')).toBeNull();
      expect(
        within(block).getByText(
          'The fund library could not be loaded, so the asset mix and costs are not shown.',
        ),
      ).toBeTruthy();
    } finally {
      lookup.failed = false;
    }
  });

  it('leaves out an archived policy', () => {
    renderSchedule([
      first,
      second({ asAt: null, holdings: [{ fundId: 'eq', name: 'Equity', value: 1 }] }, true),
    ]);
    expect(screen.queryByRole('region', { name: 'Where this money is invested' })).toBeNull();
  });
});
