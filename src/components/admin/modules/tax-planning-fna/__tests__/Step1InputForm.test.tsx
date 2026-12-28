import { expect, it, vi, beforeAll } from 'vitest';
import { act, fireEvent, render, screen, within } from '@/test/utils';
import type { TaxPlanningInputs } from '../types';
import { Step1InputForm } from '../components/Step1InputForm';

const prefill = vi.hoisted(() => ({ options: null as unknown }));
vi.mock('../../form-prefill', () => ({
  useFormPrefill: (options: unknown) => {
    prefill.options = options;
    return { PrefillUI: null, startPrefill: vi.fn() };
  },
}));

beforeAll(() => {
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  return () => {
    Element.prototype.scrollIntoView = original;
  };
});

function enter(label: string | RegExp, value: string) {
  const group = screen.getByText(label).parentElement!;
  fireEvent.change(within(group).getByRole('textbox'), { target: { value } });
}

async function choose(label: string, name: string) {
  const group = screen.getByText(label).parentElement!;
  fireEvent.keyDown(within(group).getByRole('combobox'), { key: 'Enter' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}

it('separates income, expenses and deductions in the draft and clears removed amounts on submit', async () => {
  const save = vi.fn();
  const next = vi.fn();
  render(<Step1InputForm intakeMode initialData={{}} onNext={next} onSaveDraft={save} />);
  enter(/^Age on \d/, '67');
  enter('Medical Scheme Members', '4');
  await choose('Tax Residency', 'Dual Residency');
  await choose('Marital Status', 'Married (In Community)');
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Financial data' }), { button: 0 });

  const amounts = [
    ['Employment Income', 'employmentIncome', 700000],
    ['Variable (Bonus/Comm)', 'variableIncome', 80000],
    ['Business / Director Fees (Gross)', 'businessIncome', 71000],
    ['Business Expenses (Allowable)', 'businessExpenses', 6500],
    ['Rental Income (Gross)', 'rentalIncome', 96000],
    ['Rental Expenses (Allowable)', 'rentalExpenses', 22000],
    ['Foreign Income', 'foreignIncome', 9000],
    ['Interest Income (Local)', 'interestIncome', 2300],
    ['Dividend Income', 'dividendIncome', 3800],
    ['Capital Gains (Realised)', 'capitalGainsRealised', 41000],
    ['Retirement Annuity Contributions (Annual)', 'raContributions', 42000],
    ['Pension / Provident Fund Contributions (Annual)', 'employerFundContributions', 52000],
    ['TFSA Lifetime Total', 'tfsaContributionsLifetime', 120000],
    ['TFSA Contributions This Tax Year', 'tfsaContributionsThisYear', 30000],
    ['Medical Scheme Contributions Paid (Annual)', 'medicalSchemeContributions', 48500],
    ['Out-of-Pocket Medical Expenses (Annual)', 'outOfPocketMedicalExpenses', 1350.75],
  ] as const satisfies ReadonlyArray<readonly [string, keyof TaxPlanningInputs, number]>;
  for (const [label, , amount] of amounts) enter(label, String(amount));
  fireEvent.click(screen.getByLabelText('Disability in the family'));
  fireEvent.click(screen.getByText('Save progress'));
  expect(next).not.toHaveBeenCalled();
  expect(save.mock.calls[0][0]).toMatchObject({
    age: 67,
    taxResidency: 'dual',
    maritalStatus: 'married_in_community',
    medicalSchemeMembers: 4,
    hasDisability: true,
    ...Object.fromEntries(amounts.map(([, field, value]) => [field, value])),
  });

  for (const [label] of amounts) enter(label, '');
  fireEvent.click(screen.getByText('Continue to submit'));
  expect(next.mock.calls[0][0]).toEqual({
    ...save.mock.calls[0][0],
    ...Object.fromEntries(amounts.map(([, field]) => [field, 0])),
  });
});

it('returns to the financial section and accepts a corrected negative income', () => {
  const next = vi.fn();
  render(<Step1InputForm initialData={{ age: 45, employmentIncome: -100 }} onNext={next} />);
  fireEvent.click(screen.getByText('Run calculation'));
  expect(next).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /Employment income cannot be negative/ })).toBeTruthy();
  enter('Employment Income', '240000');
  expect(screen.queryByText(/Employment income cannot be negative/)).toBeNull();
  fireEvent.click(screen.getByText('Run calculation'));
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ employmentIncome: 240000 }));
});

it('starts with no age, dependants or scheme members, so none is calculated on unasked', () => {
  // It opened at age 45 with 2 dependants and 3 scheme members, which gave a
  // client with no medical aid three members' tax credits.
  const next = vi.fn();
  render(<Step1InputForm clientId="client-1" initialData={{}} onNext={next} />);
  fireEvent.click(screen.getByText('Run calculation'));
  expect(next).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /Enter a valid age/ })).toBeTruthy();
  enter(/^Age on \d/, '52');
  fireEvent.click(screen.getByText('Run calculation'));
  expect(next.mock.calls[0][0]).toMatchObject({
    age: 52,
    numberOfDependants: 0,
    medicalSchemeMembers: 0,
  });
});

it('offers the client record for every field nobody has answered', () => {
  // A starting value sent as an answer made the record's own figure a
  // "conflict", which is skipped.
  render(
    <Step1InputForm
      clientId="client-1"
      initialData={{ employmentIncome: 0, interestIncome: 900 }}
      onNext={vi.fn()}
    />,
  );
  enter('Medical Scheme Members', '2');
  expect((prefill.options as { currentValues: unknown }).currentValues).toEqual({
    employmentIncome: 0,
    interestIncome: 900,
    medicalSchemeMembers: 2,
  });
});

it('keeps a zero that somebody typed, instead of offering the record in its place', () => {
  // The client's record says 500,000 and three members; both are out of date.
  render(<Step1InputForm clientId="client-1" initialData={{}} onNext={vi.fn()} />);
  const sent = () =>
    prefill.options as {
      currentValues: unknown;
      onApplyValues: (values: Partial<TaxPlanningInputs>) => void;
    };
  expect(sent().currentValues).toEqual({});
  act(() => sent().onApplyValues({ employmentIncome: 500_000, medicalSchemeMembers: 3 }));
  expect(sent().currentValues).toEqual({ employmentIncome: 500_000, medicalSchemeMembers: 3 });
  enter('Medical Scheme Members', '0');
  expect(sent().currentValues).toEqual({ employmentIncome: 500_000, medicalSchemeMembers: 0 });
});
