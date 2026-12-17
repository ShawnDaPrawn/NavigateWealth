/**
 * The client's own budget must count the same known expenses as the budget an
 * adviser sees in the admin client profile.
 *
 * Policy premiums are derived each time and never saved into `budgetExpenses`.
 * The admin profile holds the policy register and derives them itself; this
 * page does not, so it takes them from the portfolio summary. Before that was
 * wired, a client opening a budget their adviser had filled in saw it without
 * their premiums: different totals and more "available" income than was true.
 */
import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KnownBudgetExpense } from '../../../shared/budget/knownBudgetExpenses';

const budgetingProps = vi.fn();
const portfolioSummary = vi.fn();

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'client-1', email: 'client@example.com' }, updateUser: vi.fn() }),
}));

vi.mock('../profile/hooks/useProfileManager', () => ({
  useProfileManager: () => ({
    initialLoading: false,
    isLoading: false,
    isDirty: false,
    saveSuccess: false,
    handleSave: vi.fn(),
    handleDiscard: vi.fn(),
    handleInputChange: vi.fn(),
    profileData: { netIncome: 40_000, grossIncome: 55_000, liabilities: [] },
  }),
}));

vi.mock('../portfolio/hooks', () => ({
  usePortfolioSummary: (clientId: string | undefined) => portfolioSummary(clientId),
}));

vi.mock('../../portal/budget/BudgetPlan', () => ({
  BudgetPlan: (props: Record<string, unknown>) => {
    budgetingProps(props);
    return <div data-testid="budgeting-page" />;
  },
}));

const { ProfilePage } = await import('../ProfilePage');

function openBudget() {
  // A data router: the page's unsaved-changes guard uses `useBlocker`.
  const router = createMemoryRouter([{ path: '/profile', element: <ProfilePage /> }], {
    initialEntries: ['/profile?tab=budgeting'],
  });
  const view = render(<RouterProvider router={router} />);
  expect(screen.getByTestId('budgeting-page')).toBeTruthy();
  const props = budgetingProps.mock.calls.at(-1)?.[0] as { policyExpenses?: KnownBudgetExpense[] };
  view.unmount();
  return props;
}

describe('client profile: policy premiums in the budget', () => {
  beforeEach(() => {
    budgetingProps.mockClear();
    portfolioSummary.mockReset();
  });

  it('hands the budget the policy expenses the portfolio summary derived', () => {
    const policyBudgetExpenses: KnownBudgetExpense[] = [
      {
        id: 'policy-expense:p1',
        description: 'Discovery',
        detail: 'Medical aid premium · 12345',
        amount: 4_200,
        category: 'needs',
        source: 'policy',
      },
    ];
    portfolioSummary.mockReturnValue({
      data: { productHoldings: [], policyBudgetExpenses },
      isLoading: false,
      error: null,
    });

    expect(openBudget().policyExpenses).toEqual(policyBudgetExpenses);
    expect(portfolioSummary).toHaveBeenCalledWith('client-1');
  });

  it('still opens the budget while the summary loads or comes from an older server', () => {
    portfolioSummary.mockReturnValue({ data: undefined, isLoading: true, error: null });
    expect(openBudget().policyExpenses).toBeUndefined();

    portfolioSummary.mockReturnValue({
      data: { productHoldings: [] },
      isLoading: false,
      error: null,
    });
    expect(openBudget().policyExpenses).toBeUndefined();
  });
});
