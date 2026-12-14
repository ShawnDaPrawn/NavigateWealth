/**
 * The controls a definition can ask for: grouped fields, a field that shows
 * only while another input calls for it, toggles and decimals. Checked with a
 * definition written for the test, so the screen is tested apart from any one
 * calculator's maths.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CalculatorDefinition, CalculatorValues } from '@/shared/calculators/types';
import { savingsGrowthCalculator } from '@/shared/calculators/investment/savingsGrowth';
import { inflationCalculator } from '@/shared/calculators/utilities/inflation';

vi.mock('@/utils/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), put: vi.fn() },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/components/shared/ClientPicker', () => ({ ClientPicker: () => null }));

import { CalculatorWorkspace } from '../framework/CalculatorWorkspace';
import { enterExample } from './enterExample';
import { buildCalculatorReportHtml } from '../../../../../../shared/calculators/report';
import { formatCalculatorNumber } from '@/shared/calculators/format';

interface LoanValues {
  [key: string]: number | string | boolean;
  amount: number;
  hasDeposit: boolean;
  deposit: number;
  years: number;
  rate: number;
}

const loan: CalculatorDefinition<LoanValues> = {
  id: 'test-loan',
  title: 'Test loan',
  area: 'debt',
  summary: 'A definition that exists to exercise the controls.',
  answers: 'Does the screen draw every kind of field?',
  needs: ['An amount'],
  gives: ['A figure'],
  fields: [
    { key: 'amount', label: 'Price', kind: 'currency', group: 'The purchase' },
    {
      key: 'hasDeposit',
      label: 'Paying a deposit',
      kind: 'toggle',
      group: 'The purchase',
      help: 'Cash put down on the day.',
    },
    {
      key: 'deposit',
      label: 'Deposit',
      kind: 'currency',
      group: 'The purchase',
      visible: (v) => v.hasDeposit,
    },
    { key: 'years', label: 'Term', kind: 'number', unit: 'years', decimals: 1, group: 'The loan' },
    { key: 'rate', label: 'Rate', kind: 'percent', assumption: true },
  ],
  defaults: { amount: 100000, hasDeposit: false, deposit: 20000, years: 1, rate: 10 },
  problem: () => null,
  compute: (v) => ({
    headline: `Borrowing ${v.amount - (v.hasDeposit ? v.deposit : 0)} over ${v.years} years.`,
    figures: [
      {
        label: 'Borrowed',
        value: v.amount - (v.hasDeposit ? v.deposit : 0),
        format: 'currency',
        tone: 'bad',
      },
    ],
    tables: [
      {
        title: 'Schedule',
        columns: [
          { label: 'Year', format: 'number' },
          { label: 'Owed', format: 'currency' },
        ],
        rows: [[1, 0]],
      },
    ],
    notes: ['A note.'],
  }),
};

const erased = loan as unknown as CalculatorDefinition<CalculatorValues>;

/** Opens a calculator and enters its worked example, so there is an answer on screen. */
function renderWorkspace(calculator = erased) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <CalculatorWorkspace calculator={calculator} onBack={vi.fn()} />
    </QueryClientProvider>,
  );
  enterExample(calculator);
  return view;
}

describe('calculator fields', () => {
  it('keeps the fields of a group together under its heading', () => {
    renderWorkspace();
    const purchase = screen.getByRole('group', { name: 'The purchase' });
    expect(purchase.contains(screen.getByLabelText('Price'))).toBe(true);
    expect(purchase.contains(screen.getByLabelText('Term'))).toBe(false);
    expect(screen.getByRole('group', { name: 'The loan' })).toBeTruthy();
  });

  it('shows a field only while the inputs call for it, and uses it only then', () => {
    renderWorkspace();
    expect(screen.queryByLabelText('Deposit')).toBeNull();
    expect(screen.getAllByText('R100,000').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('switch', { name: 'Paying a deposit' }));
    // It arrives empty, and an amount left empty is nothing.
    expect(screen.getByLabelText('Deposit')).toHaveProperty('value', '');
    expect(screen.getAllByText('R100,000').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Deposit'), { target: { value: '20000' } });
    expect(screen.getAllByText('R80,000').length).toBeGreaterThan(0);
  });

  it('explains a toggle the same way as any other field', () => {
    renderWorkspace();
    const toggle = screen.getByRole('switch', { name: 'Paying a deposit' });
    const help = screen.getByText('Cash put down on the day.');
    expect(toggle.getAttribute('aria-describedby')).toBe(help.id);
  });

  it('takes a decimal where the definition allows one', () => {
    renderWorkspace();
    fireEvent.change(screen.getByLabelText('Term'), { target: { value: '2.5' } });
    expect(screen.getByText('Borrowing 100000 over 2.5 years.')).toBeTruthy();
  });

  // Review finding: the whole answer column was a live region, so a screen
  // reader re-read every row of the year-by-year table on each keystroke.
  it('announces the answer, not the tables under it', () => {
    const { container } = renderWorkspace(
      inflationCalculator as unknown as CalculatorDefinition<CalculatorValues>,
    );
    const live = container.querySelectorAll('[aria-live]');
    expect(live).toHaveLength(1);
    expect(live[0].textContent).toContain('What costs R100,000 today');
    expect(live[0].querySelector('table')).toBeNull();
    expect(container.querySelector('table')).not.toBeNull();
  });
});

// Browser finding at 360px: every table was at least 560px wide, so on a
// phone a two-column working showed its labels and hid every amount until
// the card was scrolled sideways.
describe('result tables on a phone', () => {
  it('lets a two-column table fit the card, and keeps a wide one scrolling inside it', () => {
    const narrow = renderWorkspace();
    const twoColumns = narrow.container.querySelector('table');
    expect(twoColumns?.querySelectorAll('th')).toHaveLength(2);
    expect(twoColumns?.className).not.toMatch(/min-w-/);
    // Amounts stay on one line while a long label wraps.
    expect(twoColumns?.querySelector('td:last-child')?.className).toMatch(/whitespace-nowrap/);
    narrow.unmount();

    const wide = renderWorkspace(
      savingsGrowthCalculator as unknown as CalculatorDefinition<CalculatorValues>,
    );
    const manyColumns = wide.container.querySelector('table');
    expect(manyColumns?.querySelectorAll('th').length).toBeGreaterThan(3);
    expect(manyColumns?.className).toMatch(/min-w-\[560px\]/);
  });
});

describe('the printed report', () => {
  const html = (values: LoanValues) =>
    buildCalculatorReportHtml({
      calculator: erased,
      values,
      result: loan.compute(values),
      subjectName: '',
      preparedOn: '10 Dec 2026',
      logoUrl: 'logo.svg',
    });

  it('leaves out an input the screen is not showing', () => {
    expect(html(loan.defaults)).not.toContain('<td>Deposit</td>');
    expect(html({ ...loan.defaults, hasDeposit: true })).toContain('<td>Deposit</td>');
  });

  it('writes one year as "1 year"', () => {
    // Review finding: a one-year term printed as "1 years".
    expect(html(loan.defaults)).toContain('<td>1 year</td>');
    expect(html({ ...loan.defaults, years: 3 })).toContain('<td>3 years</td>');
  });

  it('carries the colour of a figure the screen marks as good or bad', () => {
    // Review finding: a shortfall printed in the same ink as every other figure.
    expect(html(loan.defaults)).toContain('class="figure bad"');
  });

  it('keeps grouped inputs under their group', () => {
    expect(html(loan.defaults)).toContain('The purchase');
  });
});

describe('a figure on the screen and in the report', () => {
  it('writes rounding noise below half a rand as R0, not -R0', () => {
    // Found in review: growth of -1e-11 at a 0% return showed as "-R0" in a table.
    expect(formatCalculatorNumber(-1e-11, 'currency')).toBe('R0');
    expect(formatCalculatorNumber(-0.4, 'currency')).toBe('R0');
    expect(formatCalculatorNumber(-0.6, 'currency')).toBe('-R1');
    expect(formatCalculatorNumber(-0.04, 'percent')).toBe('0%');
  });
});
