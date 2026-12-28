/**
 * The net worth of the risk analysis, in the real first step: it follows the
 * assets and debts digit by digit, and a figure typed over it is the one the
 * analysis is calculated from.
 *
 * WHY THIS EXISTS: the field copied assets less debts once, on the first digit,
 * and kept it: R900,000 of assets left "2" standing as the net worth. A figure
 * typed over it was shown, and then ignored by the calculation.
 */
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils';
import { Step1InformationGathering } from '../Step1InformationGathering';
import type { InformationGatheringInput } from '../../types';

vi.mock('@/services/form-prefill-api', () => ({
  resolveFormPrefill: vi.fn(),
  logPrefillAudit: vi.fn(),
}));

const stored = {
  grossMonthlyIncome: 50000,
  netMonthlyIncome: 35000,
  currentAge: 40,
  retirementAge: 65,
  totalCurrentAssets: 0,
  totalOutstandingDebts: 0,
  totalEstateValue: 0,
} as Partial<InformationGatheringInput>;

function open(data: Partial<InformationGatheringInput> = {}) {
  const onNext = vi.fn();
  render(
    <Step1InformationGathering intakeMode initialData={{ ...stored, ...data }} onNext={onNext} />,
  );
  const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
  const type = (name: string, value: string) =>
    fireEvent.change(field(name), { target: { value } });
  return {
    netWorth: () => field('Estate worth / net worth').value,
    inSummary: () => within(screen.getByLabelText('Summary')).getByText('Net worth').nextSibling,
    type,
    leave: (name: string) => fireEvent.blur(field(name)),
    async calculated() {
      fireEvent.submit(document.querySelector('form')!);
      await waitFor(() => expect(onNext).toHaveBeenCalled());
      return onNext.mock.lastCall![0].totalEstateValue;
    },
  };
}

it('follows the assets and debts with every digit', async () => {
  const form = open();
  for (const typed of ['2', '23', '235', '2350000']) form.type('Total current assets', typed);
  form.type('Total outstanding debts', '1450000');
  expect(form.netWorth()).toBe('900,000');
  expect(form.inSummary()?.textContent).toBe('R900,000');
  expect(screen.getByText('Calculated')).toBeTruthy();
  form.type('Total outstanding debts', '2500000');
  expect(form.netWorth()).toBe('-150,000');
  expect(await form.calculated()).toBe(-150000);
});

it('calculates from the figure typed over it, until it is cleared', async () => {
  const form = open({ totalCurrentAssets: 500000 });
  form.type('Estate worth / net worth', '750000');
  expect(screen.queryByText('Calculated')).toBeNull();
  expect(screen.getByText(/Typed over assets less debts \(R500,000\)/)).toBeTruthy();
  form.type('Total current assets', '600000');
  expect(form.netWorth()).toBe('750,000');
  expect(form.inSummary()?.textContent).toBe('R750,000');
  expect(await form.calculated()).toBe(750000);

  form.type('Estate worth / net worth', '');
  expect(form.netWorth()).toBe('');
  form.leave('Estate worth / net worth');
  expect(form.netWorth()).toBe('600,000');
  expect(screen.getByText('Calculated')).toBeTruthy();
});

it('opens a stored analysis with the figure that was typed over it', () => {
  const form = open({ totalCurrentAssets: 500000, totalEstateValue: 750000 });
  expect(form.netWorth()).toBe('750,000');
  expect(screen.queryByText('Calculated')).toBeNull();
});
