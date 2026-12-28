import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import type { KnownBudgetExpense } from '@/shared/budget/knownBudgetExpenses';
import type { OwnBudgetLine } from '@/shared/budget/budgetSplit';
import { BudgetPlan } from '../BudgetPlan';

const policy: KnownBudgetExpense = {
  id: 'p1',
  description: 'Discovery',
  detail: 'Life premium · 4471',
  amount: 1_480,
  category: 'needs',
  source: 'policy',
};

function Harness({
  netIncome = 40_000,
  lines = [] as OwnBudgetLine[],
  onEditIncome = vi.fn(),
  onSave = vi.fn(),
}) {
  const [budget, setBudget] = useState(lines);
  return (
    <BudgetPlan
      netIncome={netIncome}
      policyExpenses={[policy]}
      profileData={{
        budgetExpenses: budget,
        liabilities: [{ id: 'l1', name: 'Home loan', type: 'Home Loan', monthlyPayment: 15_400 }],
      }}
      handleInputChange={(_field, next) => {
        onSave(next);
        setBudget(next);
      }}
      onEditIncome={onEditIncome}
    />
  );
}

it('shows each part of the budget against the 50/30/20 guide, counting premiums and repayments', () => {
  render(
    <Harness lines={[{ id: 'a', description: 'Groceries', amount: 3_120, category: 'needs' }]} />,
  );
  const glance = screen.getByRole('region', { name: 'Your budget at a glance' });
  expect(glance.textContent).toContain('R40,000');
  expect(glance.textContent).toContain('50% against a guide of 50%');
  expect(glance.textContent).toContain('0% against a guide of 30%');
  expect(glance.textContent).toContain(
    'Your budget leaves R20,000 a month of your take-home pay unallocated.',
  );
  const needs = screen.getByRole('region', { name: 'Needs' });
  expect(needs.textContent).toContain('From your policies · Life premium · 4471');
  expect(needs.textContent).toContain('From your debts');
  expect(needs.textContent).toContain('R20,000');
});

it('adds, edits and removes the client’s own lines through the profile', () => {
  const onSave = vi.fn();
  render(<Harness onSave={onSave} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add a line to Wants' }));
  const line = screen.getByRole('textbox', { name: 'Wants line' });
  expect(document.activeElement).toBe(line);
  fireEvent.change(line, { target: { value: 'Holidays' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Holidays, a month in rand' }), {
    target: { value: 'R5 000' },
  });
  expect(onSave.mock.calls.at(-1)?.[0]).toEqual([
    expect.objectContaining({ description: 'Holidays', amount: 5_000, category: 'wants' }),
  ]);
  expect(screen.getByRole('region', { name: 'Wants' }).textContent).toContain('R5,000');
  fireEvent.click(screen.getByRole('button', { name: 'Remove Holidays' }));
  expect(onSave.mock.calls.at(-1)?.[0]).toEqual([]);
});

it('warns when a line the client typed matches a premium already counted', () => {
  render(
    <Harness lines={[{ id: 'a', description: 'Life cover', amount: 1_480, category: 'needs' }]} />,
  );
  expect(screen.getByText(/Same amount as Discovery, which is already counted/)).toBeTruthy();
});

it('asks for take-home pay before it shows shares', () => {
  const onEditIncome = vi.fn();
  render(<Harness netIncome={0} onEditIncome={onEditIncome} />);
  expect(screen.queryByText(/unallocated/)).toBeNull();
  expect(screen.getByRole('region', { name: 'Your budget at a glance' }).textContent).toContain(
    'against a guide of 50%',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add your take-home pay' }));
  expect(onEditIncome).toHaveBeenCalled();
});

it('gives every button and field a 44px target', () => {
  // The root font is 14px, so rem sizes like size-11 fall short in the browser.
  const { container } = render(
    <Harness lines={[{ id: 'a', description: 'Groceries', amount: 3_120, category: 'needs' }]} />,
  );
  for (const el of container.querySelectorAll('button, input')) {
    expect(el.className, el.getAttribute('aria-label') ?? el.textContent ?? '').toMatch(
      /min-h-\[44px\]|size-\[44px\]/,
    );
  }
});

it('keeps the amount field narrow so the line name has room on a phone', () => {
  // A base w-full beat w-28 on the amount, squeezing the name to a sliver at 360px.
  render(
    <Harness lines={[{ id: 'a', description: 'Groceries', amount: 3_120, category: 'needs' }]} />,
  );
  const amount = screen.getByRole('textbox', { name: 'Groceries, a month in rand' });
  expect(amount.className.split(' ')).not.toContain('w-full');
  expect(amount.className).toContain('w-28');
  expect(screen.getByRole('textbox', { name: 'Needs line' }).className).toContain('flex-1');
});

it('keeps what the client is typing in an amount, cents included', () => {
  // Writing the parsed number back on every key turned "12." into "12", so a
  // decimal point could never be typed.
  const onSave = vi.fn();
  render(
    <Harness
      onSave={onSave}
      lines={[{ id: 'a', description: 'Groceries', amount: 0, category: 'needs' }]}
    />,
  );
  const amount = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Groceries, a month in rand',
  });
  fireEvent.change(amount, { target: { value: '0.' } });
  expect(amount.value).toBe('0.');
  fireEvent.change(amount, { target: { value: '1234.' } });
  expect(amount.value).toBe('1,234.');
  fireEvent.change(amount, { target: { value: '1234.5' } });
  expect(amount.value).toBe('1,234.5');
  expect(onSave.mock.calls.at(-1)?.[0]).toEqual([expect.objectContaining({ amount: 1234.5 })]);

  fireEvent.change(amount, { target: { value: '' } });
  expect(amount.value).toBe('');
  expect(onSave.mock.calls.at(-1)?.[0]).toEqual([expect.objectContaining({ amount: 0 })]);
});

it('reads a comma as the decimal sign, as a South African phone types it', () => {
  // The comma used to be dropped, and R6,500.50 for groceries became R650,050.
  const onSave = vi.fn();
  render(
    <Harness
      onSave={onSave}
      lines={[{ id: 'a', description: 'Groceries', amount: 0, category: 'needs' }]}
    />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Groceries, a month in rand' }), {
    target: { value: '6500,50' },
  });
  expect(onSave.mock.calls.at(-1)?.[0]).toEqual([expect.objectContaining({ amount: 6500.5 })]);
});
