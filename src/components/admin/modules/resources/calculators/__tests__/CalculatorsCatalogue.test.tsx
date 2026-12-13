/**
 * The calculator catalogue and the shared workspace: what a calculator does is
 * readable before it is opened, unfinished ones stay hidden from staff, and a
 * calculator recalculates as its inputs change.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { fireEvent, render as renderBare, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CALCULATORS } from '@/shared/calculators/catalogue';
import { inflationCalculator } from '@/shared/calculators/utilities/inflation';
import type {
  CalculatorDefinition,
  CalculatorValues,
  PlannedCalculator,
} from '@/shared/calculators/types';

// The real picker loads every client on mount; the workspace only needs its choice.
vi.mock('@/components/shared/ClientPicker', () => ({
  ClientPicker: () => <div>Client picker</div>,
}));

import { CalculatorsList } from '../CalculatorsList';
import { CalculatorWorkspace } from '../framework/CalculatorWorkspace';
import { enterExample } from './enterExample';

function render(ui: ReactElement) {
  const wrap = (node: ReactElement) => (
    <QueryClientProvider client={client}>{node}</QueryClientProvider>
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = renderBare(wrap(ui));
  return { ...view, rerender: (node: ReactElement) => view.rerender(wrap(node)) };
}

describe('CalculatorsList', () => {
  it('shows every live calculator with what it does', () => {
    render(<CalculatorsList onSelectCalculator={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Retirement planner' })).toBeTruthy();
    for (const calculator of CALCULATORS) {
      expect(screen.getByRole('heading', { name: calculator.title })).toBeTruthy();
      expect(screen.getByText(calculator.summary)).toBeTruthy();
    }
  });

  it('hides planned calculators from staff and marks them Soon for super admins', () => {
    // The build list is empty now that every calculator on it is built, so
    // the rule is checked with one of its own.
    const buildList: PlannedCalculator[] = [
      {
        id: 'not-built-yet',
        title: 'Not built yet',
        area: 'utilities',
        summary: 'A calculator that is on the build list.',
      },
    ];
    const planned = buildList[0];
    const { rerender } = render(
      <CalculatorsList onSelectCalculator={vi.fn()} planned={buildList} />,
    );
    expect(screen.queryByRole('heading', { name: planned.title })).toBeNull();
    expect(screen.queryByText('Soon')).toBeNull();

    rerender(<CalculatorsList onSelectCalculator={vi.fn()} showPlanned planned={buildList} />);
    expect(screen.getByRole('heading', { name: planned.title })).toBeTruthy();
    expect(screen.getAllByText('Soon')).toHaveLength(1);
    // A planned calculator cannot be opened.
    expect(screen.queryByRole('button', { name: `Open ${planned.title}` })).toBeNull();
  });

  it('opens a calculator', () => {
    const onSelect = vi.fn();
    render(<CalculatorsList onSelectCalculator={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Inflation' }));
    expect(onSelect).toHaveBeenCalledWith('inflation');
  });

  it('explains a calculator before it is opened, and opens it from there', () => {
    const onSelect = vi.fn();
    render(<CalculatorsList onSelectCalculator={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'About Bond repayment' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('The question it answers')).toBeTruthy();
    expect(within(dialog).getByText('What you need')).toBeTruthy();
    expect(within(dialog).getByText('What you get')).toBeTruthy();
    expect(within(dialog).getByText('Loan amount')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Open calculator' }));
    expect(onSelect).toHaveBeenCalledWith('bond-repayment');
  });

  it('searches by what a calculator does, and says when nothing matches', () => {
    render(<CalculatorsList onSelectCalculator={vi.fn()} />);
    const search = screen.getByRole('searchbox', { name: 'Search calculators' });

    fireEvent.change(search, { target: { value: 'home loan' } });
    expect(screen.getByRole('heading', { name: 'Bond repayment' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Inflation' })).toBeNull();

    // What to have to hand and what comes out are searched too.
    fireEvent.change(search, { target: { value: 'interest saved' } });
    expect(screen.getByRole('heading', { name: 'Bond repayment' })).toBeTruthy();

    fireEvent.change(search, { target: { value: 'zzzz' } });
    expect(screen.getByText('No calculators match')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('heading', { name: 'Inflation' })).toBeTruthy();
  });

  it('filters by planning area', () => {
    render(<CalculatorsList onSelectCalculator={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Debt and cash flow' }));
    expect(screen.getByRole('heading', { name: 'Bond repayment' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Retirement planner' })).toBeNull();
  });
});

describe('CalculatorWorkspace', () => {
  const calculator = inflationCalculator as unknown as CalculatorDefinition<CalculatorValues>;

  it('shows the answer once the figures are entered', () => {
    render(<CalculatorWorkspace calculator={calculator} onBack={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Inflation' })).toBeTruthy();
    expect(screen.queryByText('Future cost')).toBeNull();
    enterExample(calculator);
    expect(screen.getByText('Future cost')).toBeTruthy();
    expect(screen.getByText('In 20 years')).toBeTruthy();
    expect(screen.getAllByText('R265,330').length).toBeGreaterThan(0);
    expect(screen.getByText('How this is worked out')).toBeTruthy();
  });

  it('stacks the figures on a phone so a seven-figure amount is never clipped', () => {
    // Found in the browser at 360px: two figures a row cut "R1,590,004" short.
    render(<CalculatorWorkspace calculator={calculator} onBack={vi.fn()} />);
    enterExample(calculator);
    const figures = screen.getByText('Future cost').closest('.ds-stats');
    expect(figures?.className).toContain('max-sm:flex-col');
  });

  it('recalculates when an input changes, and resets', () => {
    render(<CalculatorWorkspace calculator={calculator} onBack={vi.fn()} />);
    enterExample(calculator);
    expect(screen.getByText('In 20 years')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Years ahead'), { target: { value: '10' } });
    expect(screen.getByText('In 10 years')).toBeTruthy();
    expect(screen.getAllByText('R162,889').length).toBeGreaterThan(0);

    // Reset is back to an empty screen, not to somebody else's figures.
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('Years ahead')).toHaveProperty('value', '');
    expect(screen.getByLabelText('Amount today')).toHaveProperty('value', '');
    expect(screen.getByText('No figures yet')).toBeTruthy();
    expect(screen.queryByText('Future cost')).toBeNull();
  });

  it('keeps the sign of a negative rate instead of turning a loss into a gain', () => {
    // Review finding: "-5" was read as 5, because number fields reject a minus sign.
    render(<CalculatorWorkspace calculator={calculator} onBack={vi.fn()} />);
    enterExample(calculator);
    fireEvent.change(screen.getByLabelText('Inflation'), { target: { value: '-5' } });
    expect(screen.getByLabelText('Inflation')).toHaveProperty('value', '-5');
    // Prices fall: R100,000 of goods costs less in 20 years, not more.
    expect(screen.getAllByText('R35,849').length).toBeGreaterThan(0);
  });

  it('says what to fix instead of showing a stale answer', () => {
    render(<CalculatorWorkspace calculator={calculator} onBack={vi.fn()} />);
    enterExample(calculator);
    fireEvent.change(screen.getByLabelText('Years ahead'), { target: { value: '0' } });
    expect(screen.getByText('Check the inputs')).toBeTruthy();
    expect(screen.getByText('Enter a number of years between 1 and 80.')).toBeTruthy();
    expect(screen.queryByText('Future cost')).toBeNull();
  });

  it('goes back to the catalogue', () => {
    const onBack = vi.fn();
    render(<CalculatorWorkspace calculator={calculator} onBack={onBack} />);
    fireEvent.click(screen.getByRole('button', { name: /back to calculators/i }));
    expect(onBack).toHaveBeenCalled();
  });
});
