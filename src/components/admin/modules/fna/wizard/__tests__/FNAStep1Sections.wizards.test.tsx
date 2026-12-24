/**
 * Every Step 1 split into sections refuses "Run calculation" the same way:
 * it opens the section with the problem, marks its tab, and names the
 * section and the problem in one notice whose button opens it. The notice
 * follows the inputs, so it clears once the problem is fixed.
 *
 * Before, Tax only raised a toast and stayed on the tab it was on, and
 * Estate, Investment and Retirement showed a bare message with no section.
 *
 * Risk Planning (react-hook-form, several fields at once) is covered in
 * risk-planning-fna/components/__tests__/RiskPlanningFNAWizard.clarity.test.tsx.
 * Medical Aid uses react-hook-form too, and is covered here: its Step 1 was
 * one long form of five cards before it was split into sections.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils';

vi.mock('@/components/admin/modules/form-prefill/useFormPrefill', () => ({
  useFormPrefill: () => ({
    PrefillUI: null,
    startPrefill: vi.fn(),
    refreshFromPolicies: vi.fn(),
    refreshing: false,
  }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { toast } from 'sonner';
import { Step1InformationGathering as EstateStep1 } from '../../../estate-planning-fna/components/Step1InformationGathering';
import { buildDefaultEstateInputs } from '../../../estate-planning-fna/components/estateWizardInputs';
import { Step1InformationGathering as INAStep1 } from '../../../investment-ina/components/Step1InformationGathering';
import { Step1InputForm as RetirementStep1 } from '../../../retirement-fna/components/Step1InputForm';
import { Step1InputForm as TaxStep1 } from '../../../tax-planning-fna/components/Step1InputForm';
import { Step1InputForm as MedicalStep1 } from '../../../medical-fna/components/Step1InputForm';

function tab(name: string) {
  return screen.getByRole('tab', { name: new RegExp(`^${name}`) });
}

function openTab(name: string) {
  // Radix tabs switch on mouse down.
  fireEvent.mouseDown(tab(name), { button: 0 });
  expect(tab(name).getAttribute('aria-selected')).toBe('true');
}

async function expectRefused(section: string, notice: string, onNext: ReturnType<typeof vi.fn>) {
  fireEvent.click(screen.getByRole('button', { name: /Run calculation/ }));
  await waitFor(() => expect(tab(section).getAttribute('aria-selected')).toBe('true'));
  expect(onNext).not.toHaveBeenCalled();
  expect(screen.getByText('Some details are missing or need a change.')).toBeTruthy();
  expect(screen.getByRole('button', { name: notice })).toBeTruthy();
  expect(tab(section).textContent).toContain('(has problems)');
  // The notice is the one place it is said.
  expect(toast.error).not.toHaveBeenCalled();
}

describe('Step 1 sections: a refused "Run calculation"', () => {
  it('Estate opens Family and names it, and clears once fixed', async () => {
    const onNext = vi.fn();
    const empty = buildDefaultEstateInputs();
    const { rerender } = render(
      <EstateStep1
        clientId="c-1"
        inputs={empty}
        onChange={vi.fn()}
        onNext={onNext}
        autoStartPrefill={false}
      />,
    );
    openTab('Estate records');
    await expectRefused('Family', 'Family: Enter the client’s full name', onNext);

    rerender(
      <EstateStep1
        clientId="c-1"
        inputs={{ ...empty, familyInfo: { ...empty.familyInfo, fullName: 'Jane Client', age: 60 } }}
        onChange={vi.fn()}
        onNext={onNext}
        autoStartPrefill={false}
      />,
    );
    expect(screen.queryByText('Some details are missing or need a change.')).toBeNull();
    expect(tab('Family').textContent).not.toContain('(has problems)');
  });

  it('Investment opens Client overview and names it', async () => {
    const onNext = vi.fn();
    render(
      <INAStep1
        clientId="c-1"
        inputs={{}}
        onChange={vi.fn()}
        onNext={onNext}
        autoStartPrefill={false}
      />,
    );
    openTab('Goals');
    await expectRefused(
      'Client overview',
      'Client overview: Enter the client’s age and date of birth',
      onNext,
    );
  });

  it('Retirement opens Client profile and names it', async () => {
    const onNext = vi.fn();
    render(<RetirementStep1 initialData={{}} onNext={onNext} />);
    openTab('Financial position');
    await expectRefused(
      'Client profile',
      'Client profile: Enter the client’s current age (18 or older)',
      onNext,
    );
  });

  it('Tax opens Client profile and names it, where it used to only toast', async () => {
    const onNext = vi.fn();
    render(<TaxStep1 initialData={{}} onNext={onNext} />);
    expect(screen.getByLabelText(/^Age on /)).toHaveProperty('value', '');
    expect(screen.getByLabelText('Medical Scheme Members')).toHaveProperty('value', '0');
    openTab('Financial data');
    await expectRefused('Client profile', 'Client profile: Enter a valid age', onNext);
  });

  it('the notice button opens its section', async () => {
    const onNext = vi.fn();
    render(<TaxStep1 initialData={{ age: 0 }} onNext={onNext} />);
    fireEvent.click(screen.getByRole('button', { name: /Run calculation/ }));
    await screen.findByText('Some details are missing or need a change.');
    openTab('Financial data');
    fireEvent.click(screen.getByRole('button', { name: 'Client profile: Enter a valid age' }));
    expect(tab('Client profile').getAttribute('aria-selected')).toBe('true');
  });

  it('Medical Aid opens Late joiner penalty and counts its fields', async () => {
    const onNext = vi.fn();
    render(<MedicalStep1 initialData={{ currentAge: 150 }} onNext={onNext} />);
    openTab('Budget');
    await expectRefused('Late joiner penalty', 'Late joiner penalty: 1 field', onNext);
    expect(tab('Household').textContent).not.toContain('(has problems)');
  });
});

describe('Medical Aid Step 1 sections', () => {
  it('shows one section at a time and keeps what was entered in the others', async () => {
    const onNext = vi.fn();
    render(
      <MedicalStep1 initialData={{ childrenCount: 2, netMonthlyIncome: 40000 }} onNext={onNext} />,
    );
    expect(
      ['Household', 'Health & use', 'Budget', 'Existing cover', 'Late joiner penalty'].map((name) =>
        tab(name).getAttribute('aria-selected'),
      ),
    ).toEqual(['true', 'false', 'false', 'false', 'false']);
    expect(screen.getByText('Household Composition')).toBeTruthy();
    expect(screen.queryByText('Late Joiner Penalty (LJP) Assessment')).toBeNull();

    openTab('Late joiner penalty');
    fireEvent.click(screen.getByRole('button', { name: /Run calculation/ }));
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(onNext.mock.calls[0][0]).toMatchObject({ childrenCount: 2, netMonthlyIncome: 40000 });
    expect(screen.queryByText('Some details are missing or need a change.')).toBeNull();
  });
});
