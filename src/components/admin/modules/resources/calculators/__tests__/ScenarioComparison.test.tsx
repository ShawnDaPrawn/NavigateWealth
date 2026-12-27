/**
 * A client's saved scenarios side by side: only the inputs that differ, every
 * figure, and a scenario that can no longer be calculated said so.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { retirementPlannerCalculator } from '@/shared/calculators/retirement/retirementPlanner';
import { budgetCalculator } from '@/shared/calculators/debt/budget';
import { debtPayoffCalculator } from '@/shared/calculators/debt/debtPayoff';
import { inflationCalculator } from '@/shared/calculators/utilities/inflation';
import { timeValueCalculator } from '@/shared/calculators/utilities/timeValue';
import type { CalculatorDefinition, CalculatorValues } from '@/shared/calculators/types';

const { api } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), put: vi.fn() },
}));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/components/shared/ClientPicker', () => ({
  ClientPicker: ({
    selectedClient,
    onSelect,
  }: {
    selectedClient: { firstName: string } | null;
    onSelect: (client: unknown) => void;
  }) =>
    selectedClient ? (
      <button type="button" onClick={() => onSelect(null)}>
        Clear client
      </button>
    ) : (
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
import { compareScenarios, NOT_IN_SCENARIO } from '../framework/compare';
import { ValueRow } from '../framework/ScenarioComparison';

type Erased = CalculatorDefinition<CalculatorValues>;
const inflation = inflationCalculator as unknown as Erased;
const timeValue = timeValueCalculator as unknown as Erased;
const debtPayoff = debtPayoffCalculator as unknown as Erased;
const budget = budgetCalculator as unknown as Erased;

function renderComparisonRow(row: { label: string; values: string[]; notes: string[] }) {
  render(
    <table>
      <tbody>
        <ValueRow label={row.label} values={row.values} notes={row.notes} />
      </tbody>
    </table>,
  );
}

const scenario = (id: string, name: string, inputs: Record<string, unknown>) => ({
  id,
  clientId: 'client-1',
  name,
  inputs,
  updatedAt: '2026-12-01T10:00:00Z',
});

describe('compareScenarios', () => {
  it('does not use example income to calculate an incomplete legacy scenario', () => {
    const { scenarios, inputs } = compareScenarios(
      retirementPlannerCalculator as unknown as Erased,
      [
        {
          name: 'Earlier',
          inputs: {
            currentAge: 35,
            retirementAge: 60,
            lifeExpectancyAge: 90,
            currentSavings: 250000,
            contributionAmount: 60000,
            contributionFrequency: 'annually',
          },
        },
        {
          name: 'New',
          inputs: { ...retirementPlannerCalculator.defaults, grossMonthlyIncome: 80000 },
        },
      ],
    );
    expect(scenarios[0].problem).toMatch(/income/i);
    expect(scenarios[0].headline).toBeNull();
    expect(scenarios[1].headline).toBeTruthy();
    expect(inputs.find((row) => row.label === 'Gross monthly income')?.values[0]).not.toBe(
      'R50,000',
    );
  });

  it('shows cents when projections differ despite identical rounded inputs', () => {
    const comparison = compareScenarios(
      inflation,
      [15000.01, 15000.49].map((amount) => ({
        name: String(amount),
        inputs: { amount, years: 30, inflation: 7 },
      })),
    );
    expect(comparison.inputs.map((row) => row.values)).toEqual([['R15,000.01', 'R15,000.49']]);
    expect(comparison.figures[0].values).toEqual(['R114,184', 'R114,188']);
  });

  it('lists only the inputs that differ, and every figure', () => {
    const comparison = compareScenarios(inflation, [
      { name: 'Low', inputs: { amount: 100000, years: 20, inflation: 4 } },
      { name: 'High', inputs: { amount: 100000, years: 20, inflation: 8 } },
    ]);
    expect(comparison.scenarios.map((s) => s.name)).toEqual(['Low', 'High']);
    expect(comparison.inputs).toEqual([{ label: 'Inflation', values: ['4%', '8%'] }]);
    const result = inflationCalculator.compute({ amount: 100000, years: 20, inflation: 4 });
    expect(comparison.figures.map((row) => row.label)).toEqual(
      result.figures.map((figure) => figure.label),
    );
    // 100,000 × 1.04^20 and × 1.08^20.
    expect(comparison.figures[0].values).toEqual(['R219,112', 'R466,096']);
  });

  it('says there is nothing different when the inputs match', () => {
    const same = { amount: 5000, years: 3, inflation: 6 };
    expect(
      compareScenarios(inflation, [
        { name: 'A', inputs: same },
        { name: 'B', inputs: same },
      ]).inputs,
    ).toEqual([]);
  });

  it('marks an input one scenario does not use', () => {
    const comparison = compareScenarios(timeValue, [
      { name: 'Payment', inputs: { ...timeValueCalculator.defaults, solveFor: 'payment' } },
      { name: 'Amount', inputs: { ...timeValueCalculator.defaults } },
    ]);
    const payment = comparison.inputs.find((row) => row.label === 'Paid in each month');
    expect(payment?.values).toEqual([NOT_IN_SCENARIO, 'R2,000']);
    // A figure only one scenario gives is a row of its own with a dash for the other.
    const monthly = comparison.figures.find((row) => row.label === 'Monthly payment');
    expect(monthly?.values[1]).toBe(NOT_IN_SCENARIO);
  });

  it('names the group of an input whose label is shared', () => {
    const comparison = compareScenarios(debtPayoff, [
      { name: 'Now', inputs: { ...debtPayoffCalculator.defaults } },
      { name: 'Less owed', inputs: { ...debtPayoffCalculator.defaults, balance2: 30000 } },
    ]);
    expect(comparison.inputs).toEqual([{ label: 'Debt 2: Owed', values: ['R45,000', 'R30,000'] }]);
  });

  it("keeps each figure's note, so a qualified figure is told from a plain one", () => {
    const noDebt = { homeLoan: 0, vehicleFinance: 0, otherDebt: 0 };
    const noAssets = { property: 0, investments: 0, cash: 0, otherAssets: 0 };
    const comparison = compareScenarios(budget, [
      { name: 'Debt free', inputs: { ...budgetCalculator.defaults, ...noDebt } },
      { name: 'No assets', inputs: { ...budgetCalculator.defaults, ...noAssets } },
    ]);
    const share = comparison.figures.find((row) => row.label === 'Debt as a share of assets');
    // Both come to 0%; only the note says one of them has nothing to measure against.
    expect(share?.values).toEqual(['0%', '0%']);
    expect(share?.notes).toEqual(['', 'No assets entered']);
    // A note that differs while the number does not still marks the row as differing.
    renderComparisonRow(share!);
    expect(screen.getByText('No assets entered').closest('td')?.className).toContain('font-medium');
  });

  it('keeps a scenario that can no longer be calculated, with the reason', () => {
    const comparison = compareScenarios(inflation, [
      { name: 'Fine', inputs: { amount: 100000, years: 20, inflation: 5 } },
      { name: 'Broken', inputs: { amount: 100000, years: 0, inflation: 5 } },
    ]);
    expect(comparison.scenarios[1].problem).toContain('between 1 and 80');
    expect(comparison.figures.every((row) => row.values[1] === NOT_IN_SCENARIO)).toBe(true);
  });
});

describe('scenarios side by side', () => {
  function renderWorkspace() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <CalculatorWorkspace calculator={inflation} onBack={vi.fn()} />
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is not offered with fewer than two scenarios', async () => {
    api.get.mockResolvedValue({
      scenarios: [scenario('s1', 'Low', { amount: 100000, years: 20, inflation: 4 })],
    });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    await screen.findByRole('button', { name: 'Low' });
    expect(screen.queryByRole('button', { name: 'Compare scenarios' })).toBeNull();
  });

  it('opens the comparison above the answer and closes it again', async () => {
    api.get.mockResolvedValue({
      scenarios: [
        scenario('s1', 'Low', { amount: 100000, years: 20, inflation: 4 }),
        scenario('s2', 'High', { amount: 100000, years: 20, inflation: 8 }),
      ],
    });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Compare scenarios' }));

    const heading = screen.getByRole('heading', { name: 'Scenarios side by side' });
    const table = within(heading.closest('.ds-card') as HTMLElement).getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Low' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'High' })).toBeTruthy();
    const inflationRow = within(table).getByRole('rowheader', { name: 'Inflation' }).closest('tr');
    expect(within(inflationRow as HTMLElement).getByText('8%')).toBeTruthy();
    expect(within(table).getByText('R466,096')).toBeTruthy();
    // The scenarios were fetched once: the card reads the list the saved scenarios card loaded.
    expect(api.get).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Close comparison' }));
    expect(screen.queryByRole('heading', { name: 'Scenarios side by side' })).toBeNull();
  });

  it('closes when another person is chosen', async () => {
    api.get.mockResolvedValue({
      scenarios: [
        scenario('s1', 'Low', { amount: 100000, years: 20, inflation: 4 }),
        scenario('s2', 'High', { amount: 100000, years: 20, inflation: 8 }),
      ],
    });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Compare scenarios' }));
    expect(screen.getByRole('heading', { name: 'Scenarios side by side' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear client' }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Scenarios side by side' })).toBeNull(),
    );
  });
});
