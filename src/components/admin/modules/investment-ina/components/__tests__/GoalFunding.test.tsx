import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { calculateINA } from '@/shared/fna-calculations/investment';
import { DEFAULT_ECONOMIC_ASSUMPTIONS } from '../../constants';
import type { InvestmentGoal, InvestmentINAInputs, InvestmentINASession } from '../../types';
import { InvestmentINAResultsView } from '../InvestmentINAResultsView';
import { GoalLinkedInvestmentsField, GoalLumpSumsField } from '../step1/GoalFundingFields';

const fund = {
  id: 'fund',
  productName: 'Equity',
  provider: 'Example',
  currentValue: 50000,
  monthlyContribution: 0,
  isDiscretionary: true,
};
const tuition: InvestmentGoal = {
  id: 'tuition',
  goalName: 'Tuition',
  goalType: 'education',
  goalAmountToday: 20000,
  targetDate: '2030-01-01',
  targetYear: 2030,
  priorityLevel: 'high',
  linkedInvestmentIds: ['fund'],
  currentContributionToGoal: 0,
  expectedLumpSums: [{ id: 'bonus', amount: 3000, expectedDate: '2029-06-01' }],
  useClientRiskProfile: true,
};
const deposit: InvestmentGoal = {
  ...tuition,
  id: 'deposit',
  goalName: 'Deposit',
  goalType: 'home-deposit',
  goalAmountToday: 500000,
  priorityLevel: 'low',
  expectedLumpSums: [],
  useClientRiskProfile: false,
  goalSpecificRiskProfile: 'aggressive',
};

function Editor({ changed }: { changed: (patch: Partial<InvestmentGoal>) => void }) {
  const [goal, setGoal] = useState(tuition);
  const onUpdate = (patch: Partial<InvestmentGoal>) => {
    changed(patch);
    setGoal((prev) => ({ ...prev, ...patch }));
  };
  return (
    <>
      <GoalLinkedInvestmentsField
        goal={goal}
        goals={[goal, deposit]}
        investments={[fund]}
        onUpdate={onUpdate}
      />
      <GoalLumpSumsField goal={goal} onUpdate={onUpdate} />
    </>
  );
}

function enter(label: string, value: string) {
  const field = screen.getByLabelText(label);
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
}

function sessionFor(goals: InvestmentGoal[]): InvestmentINASession {
  const date = '2028-01-01T00:00:00.000Z';
  const inputs: InvestmentINAInputs = {
    ...DEFAULT_ECONOMIC_ASSUMPTIONS,
    currentAge: 38,
    dateOfBirth: '1990-01-01',
    householdDependants: 1,
    grossMonthlyIncome: 35000,
    netMonthlyIncome: 24000,
    clientRiskProfile: 'balanced',
    discretionaryInvestments: [fund],
    totalDiscretionaryCapitalCurrent: fund.currentValue,
    totalDiscretionaryMonthlyContributions: 0,
    goals,
  };
  return {
    id: 'ina',
    clientId: 'client',
    version: 1,
    status: 'published',
    createdBy: 'advisor',
    createdAt: date,
    updatedAt: date,
    inputs,
    // The shared engine permits arbitrary goal types, but these goals use the admin union.
    results: calculateINA(inputs, new Date(date)) as InvestmentINASession['results'],
  };
}

describe('Investment goal funding', () => {
  it('reverts to an equal split when a manual share is cleared or the investment is relinked', () => {
    const changed = vi.fn();
    render(<Editor changed={changed} />);
    expect(screen.getByLabelText('Share %').getAttribute('placeholder')).toBe('50');
    enter('Share %', '40');
    expect(changed).toHaveBeenLastCalledWith({ linkedInvestmentAllocations: { fund: 40 } });
    expect(screen.getByText(/^=.*20[ ,]000/)).toBeTruthy();
    enter('Share %', '');
    expect(screen.getByText('auto: split between 2 goals')).toBeTruthy();
    enter('Share %', '75');
    const checkbox = screen.getByRole('checkbox', { name: /Equity/ });
    fireEvent.click(checkbox);
    expect(changed).toHaveBeenLastCalledWith({
      linkedInvestmentIds: [],
      linkedInvestmentAllocations: {},
    });
    expect(screen.queryByLabelText('Share %')).toBeNull();
    fireEvent.click(checkbox);
    expect(changed).toHaveBeenLastCalledWith({
      linkedInvestmentIds: ['fund'],
      linkedInvestmentAllocations: {},
    });
    expect(screen.getByText('auto: split between 2 goals')).toBeTruthy();
  });

  it('keeps the first lump sum intact when another is added, edited and removed', () => {
    const changed = vi.fn();
    render(<Editor changed={changed} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    enter('Lump sum 2 amount', '8000');
    enter('Lump sum 2 expected date', '2029-07-15');
    expect(changed).toHaveBeenLastCalledWith({
      expectedLumpSums: [
        ...tuition.expectedLumpSums,
        { id: expect.any(String), amount: 8000, expectedDate: '2029-07-15' },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove lump sum 2' }));
    expect(changed).toHaveBeenLastCalledWith({ expectedLumpSums: tuition.expectedLumpSums });
    fireEvent.click(screen.getByRole('button', { name: 'Remove lump sum 1' }));
    expect(screen.queryByText(/arriving after the target date/)).toBeNull();
  });

  it('orders shared goals by priority and explains when income cannot cover a shortfall', () => {
    const onEdit = vi.fn();
    render(<InvestmentINAResultsView session={sessionFor([deposit, tuition])} onEdit={onEdit} />);
    const [, first, second] = screen.getAllByRole('row');
    expect(within(first).getByText('Tuition')).toBeTruthy();
    expect(within(first).getByText('Fully funded')).toBeTruthy();
    expect(within(second).getByText('Deposit')).toBeTruthy();
    expect(within(second).getByText('Partly funded')).toBeTruthy();
    expect(screen.getAllByText(/shared with 1 other goal/)).toHaveLength(2);
    expect(screen.getByText('Surplus')).toBeTruthy();
    expect(screen.getByText('Shortfall')).toBeTruthy();
    expect(screen.getByText('Lump Sum Contributions')).toBeTruthy();
    expect(screen.getByText(/does not fit within the affordable budget/)).toBeTruthy();
    expect(screen.getByText('Risk profile suitability')).toBeTruthy();
    expect(screen.getByText('Basis of the calculation')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('separates a missed target date from a shortfall that monthly savings can close', () => {
    const missed = {
      ...deposit,
      targetDate: '2027-12-01',
      targetYear: 2027,
      linkedInvestmentIds: [],
    };
    render(
      <InvestmentINAResultsView
        session={sessionFor([missed, { ...tuition, linkedInvestmentIds: [] }])}
      />,
    );
    expect(screen.getByText('Invalid Timeline')).toBeTruthy();
    expect(
      screen.getByText(/The target date has passed.*fund the shortfall as a lump sum/),
    ).toBeTruthy();
    expect(screen.getByText(/Alternative: Invest a lump sum/)).toBeTruthy();
    expect(screen.queryByText(/Above the guideline/)).toBeNull();
  });
});
