import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ClientFNAView } from '../ClientFNAView';
import { InvestmentIntakeStep1 } from '../fna-intake/InvestmentIntakeStep1';
import { EstateIntakeStep1 } from '../fna-intake/EstateIntakeStep1';
import { RetirementIllustrativeProjection } from '../fna-intake/RetirementIllustrativeProjection';

const { getFNA } = vi.hoisted(() => ({ getFNA: vi.fn() }));
vi.mock('@/services/fna-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/fna-api')>()),
  getFNA,
}));

it.each([
  [
    'medical',
    {
      inputs: {
        currentPlan: {
          schemeName: 'Test Health',
          planOptionName: 'Silver Plus',
          monthlyPremium: 1450,
        },
      },
    },
    'Silver Plus',
  ],
  [
    'investment',
    {
      inputs: { clientRiskProfile: 'balanced' },
      results: { goalResults: [{ goalName: 'First house', goalStatus: 'on-track' }] },
    },
    'First house',
  ],
  [
    'estate',
    {
      inputs: {
        willInfo: { hasValidWill: 'no' },
        assets: [{ description: 'Apartment', currentValue: 2150000 }],
      },
    },
    'No Valid Will on Record',
  ],
  ['tax', { inputs: { age: 67 }, finalResults: { effectiveTaxRate: 0.182 } }, '18.20%'],
  [
    'retirement',
    {
      inputs: { currentAge: 42, retirementAge: 65 },
      results: {
        yearsToRetirement: 23,
        yearsInRetirement: 20,
        hasShortfall: true,
        shortfallPercentage: 37,
        realGrowthRate: 0.06,
        realSalaryGrowth: 0.03,
      },
    },
    'Shortfall (37%)',
  ],
] as const)(
  'renders published %s results from the client record',
  async (type, analysis, detail) => {
    getFNA.mockResolvedValueOnce({ ...analysis, updatedAt: '2025-01-22', version: 4 });
    render(<ClientFNAView clientId="client-1" fnaType={type} />);
    expect(await screen.findByText('Published Analysis')).toBeTruthy();
    expect(getFNA).toHaveBeenCalledWith('client-1', type);
    expect(screen.getByText(detail)).toBeTruthy();
  },
);

it('preserves the amounts on an existing goal while revising the target year', () => {
  const onContinue = vi.fn();
  render(
    <InvestmentIntakeStep1
      initialInputs={{
        goals: [{ id: 'g1', goalName: 'Home', targetAmount: 75000, monthlyContribution: 700 }],
      }}
      onContinue={onContinue}
      onSaveDraft={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByPlaceholderText('e.g. 2035'), { target: { value: '2040' } });
  fireEvent.click(screen.getByText('Continue'));
  expect(onContinue).toHaveBeenCalledWith(
    expect.objectContaining({
      goals: [
        expect.objectContaining({
          goalName: 'Home',
          goalAmountToday: 75000,
          currentContributionToGoal: 700,
          targetYear: 2040,
        }),
      ],
    }),
  );
});

it('stores a new asset in the estate draft without continuing', () => {
  const onContinue = vi.fn(),
    onSaveDraft = vi.fn();
  render(<EstateIntakeStep1 onContinue={onContinue} onSaveDraft={onSaveDraft} />);
  fireEvent.change(screen.getByPlaceholderText(/Primary residence/), {
    target: { value: 'House' },
  });
  fireEvent.click(screen.getByText('Save draft'));
  expect(onSaveDraft).toHaveBeenCalledWith(
    expect.objectContaining({ assets: [expect.objectContaining({ description: 'House' })] }),
  );
  expect(onContinue).not.toHaveBeenCalled();
});

it('compounds a fund for twelve months at seven percent', () => {
  const inputs = { currentAge: 64, retirementAge: 65, currentRetirementFundValue: 10000 };
  render(<RetirementIllustrativeProjection inputs={inputs} />);
  expect(screen.getByRole('alert').textContent?.replace(/[\s,]/g, '')).toContain('10723');
});
