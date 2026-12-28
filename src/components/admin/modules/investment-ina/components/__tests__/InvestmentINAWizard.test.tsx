/**
 * InvestmentINAWizard — runs the shared four-step FNA flow.
 *
 * The API and the review prefill are mocked so no HTTP calls run.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, renderInRouter as render, screen, waitFor } from '@/test/utils';

const { autoPopulateInputsMock, calculateINAMock, autoStartMock } = vi.hoisted(() => ({
  autoPopulateInputsMock: vi.fn(),
  calculateINAMock: vi.fn(),
  autoStartMock: vi.fn(),
}));

vi.mock('@/components/admin/modules/investment-ina/api', () => ({
  InvestmentINAApiService: {
    autoPopulateInputs: autoPopulateInputsMock,
    calculateINA: calculateINAMock,
    saveSession: vi.fn().mockResolvedValue({ id: 'session-1' }),
  },
}));

vi.mock('@/components/admin/modules/form-prefill/useFormPrefill', () => ({
  useFormPrefill: ({ autoStart }: { autoStart?: boolean }) => {
    autoStartMock(autoStart);
    return { PrefillUI: null };
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { InvestmentINAWizard } from '../InvestmentINAWizard';

const noop = vi.fn();

const results = {
  portfolioSummary: {
    totalGoals: 1,
    totalRequiredCapital: 100000,
    totalProjectedCapital: 80000,
    totalFundingGap: 20000,
    totalAdditionalMonthlyRequired: 500,
    goalsOnTrack: 0,
    goalsUnderfunded: 1,
    goalsOverfunded: 0,
    overallPortfolioHealth: 'needs-attention',
  },
  goalResults: [],
  recommendations: [],
  economicAssumptions: { inflationRate: 0.06, realReturnsByProfile: {} },
  calculatedAt: '2026-09-28T00:00:00Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  autoPopulateInputsMock.mockResolvedValue({
    currentAge: 44,
    discretionaryInvestments: [
      {
        id: 'inv-1',
        productName: 'Unit trust',
        provider: 'Allan Gray',
        currentValue: 250000,
        monthlyContribution: 2000,
        isDiscretionary: true,
      },
    ],
    totalDiscretionaryCapitalCurrent: 250000,
    totalDiscretionaryMonthlyContributions: 2000,
  });
  calculateINAMock.mockResolvedValue(results);
});

describe('InvestmentINAWizard', () => {
  it('uses the shared wizard title and four-step stepper', async () => {
    render(<InvestmentINAWizard open onClose={noop} clientId="c-1" clientName="Jane" />);

    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Investment Goals' })),
    );
    expect(screen.getByText('Client details')).toBeTruthy();
    expect(screen.getByText('Calculation')).toBeTruthy();
    expect(screen.getByText('Adjustments')).toBeTruthy();
    expect(screen.getByText('Review & publish')).toBeTruthy();
  });

  it('gathers information on Step 1, starting with the client overview', async () => {
    render(<InvestmentINAWizard open onClose={noop} clientId="c-1" />);

    await waitFor(() => expect(screen.getAllByText('Client overview').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: /Run calculation/ })).toBeTruthy();
  });

  it('takes client values only through the review prefill, and only records from auto-populate', async () => {
    render(<InvestmentINAWizard open onClose={noop} clientId="c-1" />);

    await waitFor(() => expect(autoStartMock).toHaveBeenLastCalledWith(true));
    expect(autoPopulateInputsMock).toHaveBeenCalledWith('c-1');
    // currentAge came back from auto-populate but is a client key: it must
    // wait for the adviser's review rather than being applied silently.
    expect((screen.getByLabelText('Current Age *') as HTMLInputElement).value).toBe('');
  });

  it('says the investments did not load instead of showing none, and opens on a retry', async () => {
    autoPopulateInputsMock.mockRejectedValueOnce(new Error('Failed to fetch'));
    render(<InvestmentINAWizard open onClose={noop} clientId="c-1" />);

    expect((await screen.findByRole('alert')).textContent).toMatch(/investments did not load/);
    expect(screen.queryByRole('button', { name: /Run calculation/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: /Run calculation/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('opens on Step 2 with the calculation run for an accepted intake', async () => {
    render(
      <InvestmentINAWizard
        open
        onClose={noop}
        clientId="c-1"
        startAtStep={2}
        intakePrefill={{ currentAge: 40, clientRiskProfile: 'balanced' }}
      />,
    );

    await waitFor(() => expect(screen.getByText('System Calculation')).toBeTruthy());
    expect(calculateINAMock).toHaveBeenCalledWith(
      'c-1',
      expect.objectContaining({ currentAge: 40, totalDiscretionaryCapitalCurrent: 250000 }),
    );
    expect(autoStartMock).not.toHaveBeenCalledWith(true);
  });
});
