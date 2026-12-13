/**
 * A calculator opens with nobody's figures on it.
 *
 * Owner finding, 2026-12-13: every calculator opened showing an answer for a
 * made-up person (a R1.5m bond, a 40-year-old on R50,000 a month), so an
 * adviser had to overwrite each figure and could print one they had missed.
 * The inputs about the person now stay empty until a client's profile, another
 * calculator, a saved scenario or the adviser supplies them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CALCULATORS } from '@/shared/calculators/catalogue';
import { bondRepaymentCalculator } from '@/shared/calculators/debt/bondRepayment';
import { debtPayoffCalculator } from '@/shared/calculators/debt/debtPayoff';
import { retirementPlannerCalculator } from '@/shared/calculators/retirement/retirementPlanner';
import { inflationCalculator } from '@/shared/calculators/utilities/inflation';
import type { CalculatorDefinition, CalculatorValues } from '@/shared/calculators/types';

const { api } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), put: vi.fn() },
}));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/components/shared/ClientPicker', () => ({
  ClientPicker: ({ onSelect }: { onSelect: (client: unknown) => void }) => (
    <button
      type="button"
      onClick={() =>
        onSelect({ id: 'client-1', firstName: 'Thandi', lastName: 'Mokoena', email: 't@x.co' })
      }
    >
      Pick client
    </button>
  ),
}));

import { CalculatorWorkspace } from '../framework/CalculatorWorkspace';

type Erased = CalculatorDefinition<CalculatorValues>;
const bond = bondRepaymentCalculator as unknown as Erased;
const debts = debtPayoffCalculator as unknown as Erased;
const planner = retirementPlannerCalculator as unknown as Erased;
const inflation = inflationCalculator as unknown as Erased;

function open(calculator: Erased) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CalculatorWorkspace calculator={calculator} onBack={vi.fn()} />
    </QueryClientProvider>,
  );
}

/** The text inputs in the card with this heading. */
function inputsIn(heading: string): HTMLInputElement[] {
  const card = screen.getByRole('heading', { name: heading }).closest('.ds-card');
  return Array.from(card?.querySelectorAll<HTMLInputElement>('input[type="text"]') ?? []);
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ scenarios: [] });
});

describe('opening a calculator', () => {
  it.each(CALCULATORS.map((calculator) => [calculator.title, calculator] as const))(
    '%s shows no figure about the person and no answer',
    (_title, calculator) => {
      open(calculator);
      const inputs = inputsIn('Inputs');
      expect(inputs.length).toBeGreaterThan(0);
      for (const input of inputs) expect(input.value, input.id).toBe('');
      expect(screen.getByText('No figures yet')).toBeTruthy();
      expect(screen.queryByText('How this is worked out')).toBeNull();
      expect(screen.getByRole('button', { name: 'Download PDF' })).toHaveProperty('disabled', true);
      cleanup();
    },
  );

  it('keeps the assumptions, which are the house figures and not the client’s', () => {
    open(planner);
    expect(screen.getByLabelText('Inflation')).toHaveProperty('value', '6');
    expect(screen.getByLabelText('Return before retirement')).toHaveProperty('value', '10');
    expect(inputsIn('Assumptions').every((input) => input.value !== '')).toBe(true);
  });

  it('says where the figures come from: the profile where there is one to read', () => {
    open(planner);
    expect(screen.getByText(/Choose a client to fill in what their profile holds/)).toBeTruthy();
    cleanup();
    // The inflation calculator reads nothing from a profile.
    open(inflation);
    expect(screen.getByText('Enter the figures and the answer appears here.')).toBeTruthy();
  });
});

describe('entering the figures', () => {
  it('waits for each figure that cannot be read as zero, and names them', () => {
    open(bond);
    type('Loan amount', '1500000');
    expect(screen.getByText('Still to enter')).toBeTruthy();
    expect(screen.getByText('Interest rate, Term.')).toBeTruthy();
    expect(screen.queryByText('Monthly instalment')).toBeNull();

    type('Interest rate', '10.5');
    expect(screen.getByText('Term.')).toBeTruthy();

    // The extra payment is an amount: left empty, it is nothing.
    type('Term', '20');
    expect(screen.queryByText('Still to enter')).toBeNull();
    expect(screen.getByLabelText('Extra paid each month')).toHaveProperty('value', '');
    expect(screen.getByText('Monthly instalment')).toBeTruthy();
    expect(screen.getAllByText('R14,976').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Download PDF' })).toHaveProperty('disabled', false);
  });

  it('takes a typed zero as an answer, where an empty field is not one', () => {
    open(bond);
    type('Loan amount', '1500000');
    type('Term', '20');
    type('Interest rate', '0');
    // An interest-free loan is a calculation; a missing rate is not.
    expect(screen.queryByText('Still to enter')).toBeNull();
    expect(screen.getAllByText('R6,250').length).toBeGreaterThan(0);

    type('Interest rate', '');
    expect(screen.getByText('Still to enter')).toBeTruthy();
    expect(screen.getByText('Interest rate.')).toBeTruthy();
    expect(screen.queryByText('Monthly instalment')).toBeNull();
  });

  it('goes on to the calculator’s own check once everything is entered', () => {
    open(bond);
    type('Interest rate', '10.5');
    type('Term', '20');
    // The loan amount is an amount, so it is not waited for; the calculator asks for it.
    expect(screen.getByText('Check the inputs')).toBeTruthy();
    expect(screen.getByText('Enter the loan amount.')).toBeTruthy();
  });

  it('names the group of a field whose label is shared', () => {
    open(debts);
    const owed = screen.getAllByLabelText('Owed');
    fireEvent.change(owed[0], { target: { value: '12000' } });
    fireEvent.change(owed[1], { target: { value: '45000' } });
    expect(screen.getByText('Still to enter')).toBeTruthy();
    expect(screen.getByText('Interest rate (Debt 1), Interest rate (Debt 2).')).toBeTruthy();
  });

  it('empties every input on Reset, a typed zero included', () => {
    open(bond);
    type('Loan amount', '1500000');
    type('Interest rate', '0');
    type('Term', '20');
    expect(screen.getByLabelText('Interest rate')).toHaveProperty('value', '0');

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    for (const input of inputsIn('Inputs')) expect(input.value, input.id).toBe('');
    expect(screen.getByText('No figures yet')).toBeTruthy();
  });
});

describe('a client whose profile holds nothing for this calculator', () => {
  it('leaves the inputs empty and offers nothing to save', async () => {
    open(bond);
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    await screen.findByText('Nothing saved for this client in this calculator yet.');
    for (const input of inputsIn('Inputs')) expect(input.value, input.id).toBe('');
    expect(screen.getByText('No figures yet')).toBeTruthy();

    // A name alone is not a scenario: there are no inputs to save yet.
    type('Save these inputs as', 'Baseline');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    type('Loan amount', '1500000');
    type('Interest rate', '10.5');
    type('Term', '20');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
  });
});
