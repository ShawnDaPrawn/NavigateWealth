/**
 * The policy form's Funds input: funds picked from the fund library (or
 * named when the library lacks them), each with a value and a share of new
 * contributions, and the rows cleaned on save.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, renderWithQueryClient as render, screen, within } from '@/test/utils';
import type { Fund } from '@/shared/funds/fund';
import type { FundHoldings } from '@/shared/funds/holdings';

const funds: Fund[] = [
  {
    id: 'bal',
    name: 'Allan Gray Balanced Fund',
    manager: 'Allan Gray',
    asisaCategory: 'SA Multi-Asset High Equity',
    isin: null,
    shareClass: null,
    currency: 'ZAR',
    inceptionDate: null,
    mix: { equity: 60, bonds: 20, property: 5, cash: 10, other: 5 },
    offshore: 30,
    annualCost: 1.5,
    factSheetDate: '2026-09-30',
    factSheetUrl: null,
    returns: { y1: null, y3: null, y5: null, y10: null, si: null },
    factSheetCheck: null,
    archived: false,
    onWebsite: false,
    updatedAt: '2026-12-13T00:00:00Z',
  },
];
const lookup = { truncated: false };
vi.mock('../useFundLookup', () => ({
  useFundLookup: () => ({
    active: funds,
    byId: new Map(funds.map((f) => [f.id, f])),
    truncated: lookup.truncated,
    isLoading: false,
    failed: false,
  }),
}));

const list = vi.fn();
vi.mock('@/utils/funds/fundsApi', () => ({
  fundsApi: { list: (...args: unknown[]) => list(...args) },
}));

import { FundTableInput } from '../FundTableInput';

beforeAll(() => {
  // jsdom has no scrollIntoView; the command list calls it on the active item.
  Element.prototype.scrollIntoView = vi.fn();
});
import { cleanFundValues, hasPolicyValue } from '../policyFormModel';

function Harness({
  initial,
  onChange,
  units,
}: {
  initial?: unknown;
  onChange: (v: FundHoldings) => void;
  units?: boolean;
}) {
  const [value, setValue] = useState<unknown>(initial);
  return (
    <FundTableInput
      id="funds"
      label="Funds"
      units={units}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('FundTableInput', () => {
  it('captures units and the unit price when the structure asks, and works the value out', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} units />);
    fireEvent.click(screen.getByRole('button', { name: 'Add fund' }));
    expect(screen.getByText('Unit price')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Fund 1 units'), { target: { value: '30000' } });
    fireEvent.change(screen.getByLabelText('Fund 1 unit price'), { target: { value: '25.5' } });
    expect(onChange).toHaveBeenLastCalledWith({
      asAt: null,
      holdings: [
        {
          fundId: null,
          name: '',
          value: 765000,
          contribution: null,
          units: 30000,
          unitPrice: 25.5,
        },
      ],
    });
    // The value can still be typed over, as the statement gives it.
    fireEvent.change(screen.getByLabelText('Fund 1 value'), { target: { value: '765010' } });
    expect(onChange.mock.lastCall?.[0].holdings[0].value).toBe(765010);
  });

  it('asks for no units unless the structure does', () => {
    render(<Harness onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add fund' }));
    expect(screen.queryByLabelText('Fund 1 units')).toBeNull();
  });

  it('finds a fund by its ISIN, and does not offer to record the ISIN as a name', () => {
    const onChange = vi.fn();
    funds[0].isin = 'ZAE000001012';
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add fund' }));
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.change(screen.getByPlaceholderText('Search the fund library'), {
      target: { value: 'zae000001012' },
    });
    expect(screen.queryByText('Not in the library')).toBeNull();
    fireEvent.click(screen.getByText('Allan Gray Balanced Fund'));
    expect(onChange.mock.lastCall?.[0].holdings[0]).toMatchObject({ fundId: 'bal' });
    funds[0].isin = null;
  });

  it('picks a fund from the library and records its value and contribution share', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add fund' }));
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(screen.getByText('Allan Gray Balanced Fund'));
    fireEvent.change(screen.getByLabelText('Fund 1 value'), { target: { value: '618450' } });
    fireEvent.change(screen.getByLabelText('Fund 1 share of new contributions'), {
      target: { value: '60' },
    });
    fireEvent.change(screen.getByLabelText('Values at'), { target: { value: '2026-11-30' } });

    expect(onChange).toHaveBeenLastCalledWith({
      asAt: '2026-11-30',
      holdings: [
        { fundId: 'bal', name: 'Allan Gray Balanced Fund', value: 618450, contribution: 60 },
      ],
    });
    expect(screen.getByText(/Total R618,450/)).toBeTruthy();
    expect(screen.getByText(/New contributions 60%, not 100%/)).toBeTruthy();
  });

  it('searches the server when the library is too big to load whole', async () => {
    lookup.truncated = true;
    list.mockResolvedValue({
      funds: [{ ...funds[0], id: 'zeta', name: 'Zeta Global Fund', asisaCategory: null }],
      truncated: false,
    });
    try {
      const onChange = vi.fn();
      render(<Harness onChange={onChange} />);
      fireEvent.click(screen.getByRole('button', { name: 'Add fund' }));
      fireEvent.click(screen.getByRole('combobox'));
      fireEvent.change(screen.getByPlaceholderText('Search the fund library'), {
        target: { value: 'zeta' },
      });
      fireEvent.click(await screen.findByText('Zeta Global Fund'));
      expect(list).toHaveBeenCalledWith({ q: 'zeta' });
      expect(onChange).toHaveBeenLastCalledWith({
        asAt: null,
        holdings: [{ fundId: 'zeta', name: 'Zeta Global Fund', value: null, contribution: null }],
      });
    } finally {
      lookup.truncated = false;
    }
  });

  it('names a fund that is not in the library, and removes a row', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add fund' }));
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.change(screen.getByPlaceholderText('Search the fund library'), {
      target: { value: 'Private Share Portfolio' },
    });
    fireEvent.click(screen.getByText(/Use .Private Share Portfolio./));
    expect(screen.getByText('Not in the fund library')).toBeTruthy();
    expect(onChange).toHaveBeenLastCalledWith({
      asAt: null,
      holdings: [
        { fundId: null, name: 'Private Share Portfolio', value: null, contribution: null },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Remove fund 1' }));
    expect(onChange).toHaveBeenLastCalledWith({ asAt: null, holdings: [] });
  });

  it('opens with the funds already saved', () => {
    render(
      <Harness
        initial={{
          asAt: '2026-10-31',
          holdings: [
            { fundId: 'bal', name: 'Allan Gray Balanced Fund', value: 1000, contribution: 100 },
          ],
        }}
        onChange={vi.fn()}
      />,
    );
    expect(within(screen.getByRole('combobox')).getByText('Allan Gray Balanced Fund')).toBeTruthy();
    expect((screen.getByLabelText('Values at') as HTMLInputElement).value).toBe('2026-10-31');
    expect(screen.getByText(/New contributions 100%/).textContent).not.toMatch(/not 100%/);
  });
});

describe('saving funds', () => {
  const structure = [
    { id: 'funds', type: 'fund_table' },
    { id: 'notes', type: 'long_text' },
  ];

  it('drops blank rows, and an emptied list saves as nothing', () => {
    expect(
      cleanFundValues(
        {
          funds: {
            asAt: '2026-11-30',
            holdings: [
              { fundId: 'bal', name: 'Allan Gray Balanced Fund', value: 5, contribution: null },
              { fundId: null, name: '', value: null, contribution: null },
            ],
          },
        },
        structure,
      ),
    ).toEqual({
      funds: {
        asAt: '2026-11-30',
        holdings: [
          { fundId: 'bal', name: 'Allan Gray Balanced Fund', value: 5, contribution: null },
        ],
      },
    });
    expect(cleanFundValues({ funds: { asAt: null, holdings: [] } }, structure)).toEqual({
      funds: '',
    });
    expect(cleanFundValues({ notes: 'x' }, structure)).toEqual({ notes: 'x' });
    expect(hasPolicyValue({ asAt: null, holdings: [] })).toBe(false);
  });
});
