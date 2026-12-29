import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils';
import type { useFormPrefill } from '../../form-prefill';
import { Step1InputForm } from '../components/Step1InputForm';

const starts = vi.hoisted(() => vi.fn());
vi.mock('../../form-prefill', () => ({
  useFormPrefill: ({ autoStart, onApplyValues }: Parameters<typeof useFormPrefill>[0]) => {
    starts(autoStart);
    return {
      PrefillUI: null,
      refreshing: false,
      refreshFromPolicies: () =>
        onApplyValues({
          existingPlanType: 'Savings plan',
          existingTotalPremium: 2800,
          existingLJP: null,
          childrenCount: undefined,
        }),
    };
  },
}));

const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const enter = (name: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });

it('applies policy details without overwriting unrelated household and premium entries', async () => {
  const next = vi.fn();
  render(<Step1InputForm clientId="c1" onNext={next} />);
  enter('Children', '2');
  enter('Adult Dependants', '1');
  tab('Existing cover');
  enter(/Current Late Joiner Penalty/, '120');
  enter(/Medical Savings Account/, '6300');
  enter(/Dependants on This Plan/, '3');
  fireEvent.click(screen.getByText('Load from Policies'));
  expect(screen.getByDisplayValue('Savings plan')).toBeTruthy();
  enter(/Total Monthly Premium/, '2850.50');
  tab('Late joiner penalty');
  enter('Current Age', '44');
  fireEvent.click(screen.getByText('Run calculation'));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  expect(starts).toHaveBeenLastCalledWith(true);
  expect(next.mock.calls[0][0]).toMatchObject({
    childrenCount: 2,
    adultDependantsCount: 1,
    existingPlanType: 'Savings plan',
    existingTotalPremium: 2850.5,
    existingLJP: 120,
    existingMSA: 6300,
    existingDependents: 3,
  });
});

it('asks for an age that is not on file, instead of taking the client for 30', async () => {
  const next = vi.fn();
  render(<Step1InputForm clientId="c1" onNext={next} />);

  fireEvent.click(screen.getByText('Run calculation'));

  // The section with the missing answer opens by itself.
  expect(await screen.findByText('Enter the age')).toBeTruthy();
  const age = screen.getByLabelText<HTMLInputElement>('Current Age');
  expect(age.value).toBe('');
  expect(next).not.toHaveBeenCalled();

  enter('Current Age', '58');
  enter('Current Age', '');
  fireEvent.click(screen.getByText('Run calculation'));
  expect(await screen.findByText('Enter the age')).toBeTruthy();
  expect(next).not.toHaveBeenCalled();

  enter('Current Age', '58');
  fireEvent.click(screen.getByText('Run calculation'));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  expect(next.mock.calls[0][0]).toMatchObject({ currentAge: 58 });
});

it('saves utilisation and budget across tabs and switches between late joiner inputs', async () => {
  const next = vi.fn();
  const save = vi.fn();
  render(<Step1InputForm intakeMode onNext={next} onSaveDraft={save} />);
  tab('Health & use');
  fireEvent.click(screen.getByText('2+'));
  fireEvent.click(screen.getByRole('switch', { name: 'Planned Procedures' }));
  tab('Budget');
  enter(/Annual Day-to-Day Spend/, '9400');
  enter(/Net Monthly Income/, '34000');
  fireEvent.click(screen.getByText('High'));
  tab('Late joiner penalty');
  const fallback = /Years Without Medical Aid/;
  const years = /Years of Creditable Cover/;
  enter('Current Age', '51');
  enter(fallback, '6');
  fireEvent.click(screen.getByText('Save progress'));
  expect(next).not.toHaveBeenCalled();
  expect(save.mock.calls[0][0]).toMatchObject({
    annualDayToDayEstimate: 9400,
    netMonthlyIncome: 34000,
    cashflowSensitivity: 'High',
    currentAge: 51,
    yearsWithoutCoverAfter35: 6,
    chronicPmbCount: 2,
    plannedProcedures24m: true,
  });

  const exemption = screen.getByRole('switch', { name: /Covered Since Before April 2001/ });
  fireEvent.click(exemption);
  expect(screen.queryByLabelText(fallback)).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>(years).disabled).toBe(true);
  fireEvent.click(exemption);
  expect(screen.getByLabelText<HTMLInputElement>(fallback).value).toBe('6');
  enter(years, '18');
  expect(screen.queryByLabelText(fallback)).toBeNull();
  fireEvent.click(screen.getByText('Continue to submit'));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  expect(next.mock.calls[0][0]).toMatchObject({
    creditableCoverageYearsAfter21: 18,
    coveredBeforeApril2001: false,
    annualDayToDayEstimate: 9400,
  });
});
