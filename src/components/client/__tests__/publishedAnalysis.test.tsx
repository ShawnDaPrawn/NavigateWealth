import { fireEvent, render, screen, within } from '@testing-library/react';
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

const estateDraft = {
  willInfo: { hasValidWill: 'yes' },
  familyInfo: { maritalStatus: 'widowed' },
  assets: [{ id: 'house', description: 'House', value: 1200000 }],
  liabilities: [{ id: 'bond', description: 'Mortgage', value: 600000 }],
  planningNotes: 'Update will',
};

it('adds assets and liabilities to a draft and continues with only the retained rows', () => {
  const onSaveDraft = vi.fn(),
    onContinue = vi.fn();
  render(
    <EstateIntakeStep1
      initialInputs={estateDraft}
      onSaveDraft={onSaveDraft}
      onContinue={onContinue}
    />,
  );
  function fill(input: HTMLElement, value: string) {
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  }
  fireEvent.click(screen.getByText('Add asset'));
  fill(screen.getAllByPlaceholderText(/Primary residence/)[1], 'Vehicle');
  fill(screen.getAllByLabelText('Asset value')[1], '125000');
  fireEvent.click(screen.getByText('Add liability'));
  fill(screen.getAllByPlaceholderText(/Home loan/)[1], 'Car finance');
  fill(screen.getAllByLabelText('Outstanding balance')[1], '13000');
  fill(screen.getByDisplayValue('Update will'), 'Review beneficiaries');
  fireEvent.click(screen.getByText('Save draft'));
  expect(onSaveDraft).toHaveBeenCalledWith({
    ...estateDraft,
    assets: [
      ...estateDraft.assets,
      { id: expect.any(String), description: 'Vehicle', value: 125000 },
    ],
    liabilities: [
      ...estateDraft.liabilities,
      { id: expect.any(String), description: 'Car finance', value: 13000 },
    ],
    planningNotes: 'Review beneficiaries',
  });
  expect(onContinue).not.toHaveBeenCalled();
  const [saved] = onSaveDraft.mock.calls[0];
  for (const description of ['House', 'Mortgage']) {
    const row = screen.getByDisplayValue(description).parentElement!;
    fireEvent.click(within(row).getByRole('button'));
  }
  fireEvent.click(screen.getByText('Continue'));
  expect(onContinue).toHaveBeenCalledWith({
    ...saved,
    assets: [saved.assets[1]],
    liabilities: [saved.liabilities[1]],
  });
  expect(saved.assets).toHaveLength(2);
  expect(saved.liabilities).toHaveLength(2);
});

it('shows the existing facts without editing or submission controls when the estate is read-only', () => {
  render(
    <EstateIntakeStep1
      readOnly
      initialInputs={estateDraft}
      onContinue={vi.fn()}
      onSaveDraft={vi.fn()}
    />,
  );
  for (const description of ['House', 'Mortgage', 'Update will']) {
    expect(screen.getByDisplayValue(description).hasAttribute('disabled')).toBe(true);
  }
  expect(screen.getByLabelText('Asset value').hasAttribute('disabled')).toBe(true);
  expect(screen.getByLabelText('Outstanding balance').hasAttribute('disabled')).toBe(true);
  expect(screen.queryByRole('button')).toBeNull();
});
