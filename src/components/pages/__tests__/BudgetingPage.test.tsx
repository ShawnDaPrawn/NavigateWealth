import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { toast } from 'sonner';

vi.mock('../ui/svg-charts', () => ({
  SVGBarChart: () => <div data-testid="bar-chart" />,
  SVGLineChart: () => <div data-testid="line-chart" />,
  SVGPieChart: () => <div data-testid="pie-chart" />,
  SVGAreaSparkline: () => <div data-testid="sparkline" />,
}));

import { BudgetingPage } from '../BudgetingPage';

describe('BudgetingPage', () => {
  it('renders without crashing', () => {
    const { container } = render(
      <MemoryRouter>
        <BudgetingPage />
      </MemoryRouter>,
    );
    expect(container.firstChild).toBeDefined();
  });

  it('renders a non-empty page', () => {
    const { container } = render(
      <MemoryRouter>
        <BudgetingPage />
      </MemoryRouter>,
    );
    expect(container.innerHTML.length).toBeGreaterThan(100);
  });

  it('renders income and expense inputs', () => {
    render(
      <MemoryRouter>
        <BudgetingPage />
      </MemoryRouter>,
    );
    const matches = screen.getAllByText(/budget/i);
    expect(matches.length).toBeGreaterThan(0);
  });

  it('invokes onEmptyStateAction (instead of navigating away) from the empty state', () => {
    const onEmptyStateAction = vi.fn();
    render(
      <MemoryRouter>
        {/* netIncome defaults to 0 -> empty state is shown */}
        <BudgetingPage onEmptyStateAction={onEmptyStateAction} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Go to Personal Info/i }));
    expect(onEmptyStateAction).toHaveBeenCalledTimes(1);
  });

  it('renders expenses supplied via profileData.budgetExpenses', () => {
    render(
      <MemoryRouter>
        <BudgetingPage
          netIncome={63000}
          grossIncome={79000}
          profileData={{
            budgetExpenses: [
              { id: '1', description: 'Rent payment', amount: 12000, category: 'needs' },
            ],
          }}
          handleInputChange={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Rent payment')).toBeDefined();
  });

  it('persists a new expense through handleInputChange', () => {
    const handleInputChange = vi.fn();
    render(
      <MemoryRouter>
        <BudgetingPage
          netIncome={63000}
          grossIncome={79000}
          profileData={{ budgetExpenses: [] }}
          handleInputChange={handleInputChange}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText('Add Your First Expense'));
    fireEvent.change(screen.getByLabelText(/Description/i), {
      target: { value: 'Groceries' },
    });
    fireEvent.change(screen.getByLabelText(/Monthly Amount/i), {
      target: { value: '2500' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));

    expect(handleInputChange).toHaveBeenCalledWith('budgetExpenses', [
      expect.objectContaining({ description: 'Groceries', amount: 2500, category: 'needs' }),
    ]);
  });
});

describe('BudgetingPage known expenses', () => {
  it('fills in liability repayments and policy premiums without saving them as expenses', () => {
    const handleInputChange = vi.fn();
    render(
      <MemoryRouter>
        <BudgetingPage
          netIncome={60000}
          grossIncome={80000}
          profileData={{
            budgetExpenses: [],
            liabilities: [
              { id: 'l1', name: 'Credit Card', type: 'Credit Card', monthlyPayment: 5000 },
            ],
          }}
          handleInputChange={handleInputChange}
          policyExpenses={[
            {
              id: 'policy-expense:p1',
              description: 'Brightrock',
              detail: 'Life cover premium',
              amount: 1450,
              category: 'needs',
              source: 'policy',
            },
          ]}
        />
      </MemoryRouter>,
    );

    expect(screen.queryByText('No Expenses Yet')).toBeNull();
    expect(screen.getByText('Credit Card')).toBeDefined();
    expect(screen.getByText('Brightrock')).toBeDefined();
    expect(screen.getByText(/2 filled in from liabilities and policies/)).toBeDefined();
    expect(screen.getAllByText(/R\s?6[\s,]?450/).length).toBeGreaterThan(0);
    expect(handleInputChange).not.toHaveBeenCalled();
  });

  it('flags a typed-in expense with the same amount as a known one', () => {
    render(
      <MemoryRouter>
        <BudgetingPage
          netIncome={60000}
          profileData={{
            budgetExpenses: [
              { id: '1', description: 'Card payment', amount: 5000, category: 'needs' },
            ],
            liabilities: [{ id: 'l1', name: 'Credit Card', monthlyPayment: 5000 }],
          }}
          handleInputChange={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Same amount as Credit Card/)).toBeDefined();
  });
});

describe('Budget changes', () => {
  afterEach(() => vi.unstubAllGlobals());
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const change = (name: RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  const balanced = [
    { id: 'rent', description: 'Rent', category: 'needs', amount: 5000 },
    { id: 'travel', description: 'Holidays', category: 'wants', amount: 3000 },
    { id: 'fund', description: 'Reserve', category: 'savings', amount: 2000 },
  ];

  it('uses embedded income and updates just the edited expense while preserving its ID', () => {
    vi.stubGlobal('scrollTo', vi.fn());
    const save = vi.fn();
    const profileData = {
      netMonthlyIncome: '10000',
      grossMonthlyIncome: '12000',
      budgetExpenses: balanced,
    };
    render(
      <BudgetingPage embedded netIncome={500} profileData={profileData} handleInputChange={save} />,
      { wrapper: MemoryRouter },
    );
    expect(screen.getByText(/Excellent Budget!/)).toBeTruthy();
    expect(screen.queryByText(/Unallocated Income/)).toBeNull();
    expect(screen.getAllByText('Near Limit')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Rent' }));
    expect(screen.getByDisplayValue('Rent')).toBeTruthy();
    change(/Monthly Amount/, '5100');
    click('Save');
    expect(save).toHaveBeenCalledWith('budgetExpenses', [
      { ...balanced[0], amount: 5100 },
      balanced[1],
      balanced[2],
    ]);
  });

  it('counts an edited expense once in what is left of its category, and says when it is over', () => {
    vi.stubGlobal('scrollTo', vi.fn());
    const profileData = { budgetExpenses: [{ ...balanced[0], amount: 4000 }, balanced[1]] };
    render(
      <BudgetingPage netIncome={10000} profileData={profileData} handleInputChange={vi.fn()} />,
      { wrapper: MemoryRouter },
    );
    const impact = () => screen.getByText('Budget Impact:').parentElement?.textContent;

    // R5 000 for needs, of which the rent takes R4 000.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Rent' }));
    expect(impact()).toMatch(/R\s?1[,\s]?000(\.00)? remaining in Needs/);
    change(/Monthly Amount/, '4500');
    expect(impact()).toMatch(/R\s?500(\.00)? remaining in Needs/);
    change(/Monthly Amount/, '5750');
    expect(impact()).toMatch(/R\s?750(\.00)? over the recommended amount for Needs/);
  });

  it('reports the shortfall and category warnings when spending exceeds net income', () => {
    const profileData = {
      budgetExpenses: [
        { ...balanced[0], amount: 6500 },
        { ...balanced[1], amount: 4200 },
      ],
    };
    render(
      <BudgetingPage netIncome={10000} profileData={profileData} handleInputChange={vi.fn()} />,
      { wrapper: MemoryRouter },
    );
    expect(screen.getByText(/exceed your net income by R\s?700/)).toBeTruthy();
    expect(screen.getByText(/65% to Needs/)).toBeTruthy();
    expect(screen.getByText(/42% on Wants/)).toBeTruthy();
    expect(screen.getByText(/only saving 0%/)).toBeTruthy();
    expect(screen.queryByText(/Excellent Budget!/)).toBeNull();
  });

  it('validates local expenses and requires confirmation before removing one', async () => {
    const refused = vi.spyOn(toast, 'error');
    const answer = async (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete Transport' }));
      const ask = within(await screen.findByRole('alertdialog'));
      fireEvent.click(ask.getByRole('button', { name }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    };
    render(<BudgetingPage netIncome={10000} />, { wrapper: MemoryRouter });
    click('Add Expense');
    change(/Monthly Amount/, '650');
    click('Save');
    expect(refused).toHaveBeenCalledWith('Enter a description');
    change(/Description/, 'Transport');
    click('Save');
    expect(screen.getByText('Transport')).toBeTruthy();
    await answer('Cancel');
    expect(screen.getByText('Transport')).toBeTruthy();
    await answer('Delete');
    expect(screen.getByText('No Expenses Yet')).toBeTruthy();
    expect(screen.queryByText('Transport')).toBeNull();
  });
});
