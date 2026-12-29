import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { useFormPrefill } from '../../form-prefill';
import { RetirementFNAResultsView } from '../components/RetirementFNAResultsView';
import { calculateRetirementFNA } from '../utils/calculation-engine';
import { Step1InputForm } from '../components/Step1InputForm';
import { Step3ManualAdjustment } from '../components/Step3ManualAdjustment';

const prefill = vi.hoisted(() => vi.fn());
// Like the real one: asks once when a new form opens for a client.
vi.mock('../../form-prefill', async () => {
  const { useEffect, useRef } = await import('react');
  return {
    useFormPrefill: (options: Parameters<typeof useFormPrefill>[0]) => {
      const { clientId, autoStart, onApplyValues } = options;
      const started = useRef(false);
      useEffect(() => {
        if (!clientId || !autoStart || started.current) return;
        started.current = true;
        onApplyValues(prefill());
      });
      return { PrefillUI: null };
    },
  };
});

function enter(label: RegExp, value: string) {
  const field = screen.getByLabelText(label);
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
}

const submit = () => fireEvent.click(screen.getByRole('button', { name: /Run calculation/ }));

describe('Retirement intake and adviser calculation', () => {
  beforeEach(() => {
    prefill.mockReset();
  });
  it('guides the adviser to missing income and submits distinct capital, income and rate inputs', () => {
    const onNext = vi.fn();
    render(<Step1InputForm initialData={{ currentAge: 17, retirementAge: 35 }} onNext={onNext} />);
    submit();
    expect(screen.getByText(/18 or older/)).toBeTruthy();
    enter(/Current Age/, '42');
    expect(screen.getByText(/Retirement age must be after/)).toBeTruthy();
    enter(/Intended Retirement Age/, '65');
    expect(screen.getByText('23 years')).toBeTruthy();
    submit();
    expect(screen.getByText(/Enter the gross monthly income/)).toBeTruthy();
    expect(onNext).not.toHaveBeenCalled();
    enter(/Net Monthly Income/, '23000');
    expect(screen.queryByText(/Enter the gross monthly income/)).toBeNull();
    enter(/Gross Monthly Income/, '31000');
    enter(/Current Retirement Capital/, '100000');
    enter(/Current Monthly Contribution/, '2200');
    enter(/Other Capital/, '60000');
    enter(/Other Guaranteed/, '1200');
    enter(/Inflation Rate/, '5.75');
    enter(/Salary Escalation/, '6.5');
    enter(/Pre-Retirement Return/, '10');
    enter(/Post-Retirement Return/, '7');
    enter(/Years in Retirement/, '22');
    enter(/Target Income Ratio/, '72');
    submit();
    expect(onNext).toHaveBeenCalledWith(
      {
        currentAge: 42,
        retirementAge: 65,
        currentGrossMonthlyIncome: 31000,
        currentMonthlyIncome: 23000,
        currentRetirementSavings: 100000,
        currentMonthlyContribution: 2200,
        otherRetirementCapital: 60000,
        otherMonthlyRetirementIncome: 1200,
      },
      {
        inflationRate: 0.0575,
        salaryEscalation: 0.065,
        preRetirementReturn: 0.1,
        postRetirementReturn: 0.07,
        yearsInRetirement: 22,
        replacementRatio: 0.72,
      },
    );
  });

  it('maps legacy prefill fields once, preserving separate gross and net amounts', () => {
    prefill.mockReturnValueOnce({
      currentAge: '42',
      intendedRetirementAge: '62',
      grossMonthlyIncome: '50000',
      netMonthlyIncome: '36000',
      totalMonthlyContribution: '3100',
      totalCurrentRetirementCapital: '130000',
    });
    const onNext = vi.fn();
    render(<Step1InputForm clientId="client" initialData={{}} onNext={onNext} />);
    expect(screen.getByText('20 years')).toBeTruthy();
    submit();
    expect(prefill).toHaveBeenCalledOnce();
    expect(onNext).toHaveBeenCalledWith(
      {
        currentAge: 42,
        retirementAge: 62,
        currentGrossMonthlyIncome: 50000,
        currentMonthlyIncome: 36000,
        currentMonthlyContribution: 3100,
        currentRetirementSavings: 130000,
      },
      expect.anything(),
    );
  });

  it('accepts net-only records without inventing gross income, savings or contributions', () => {
    prefill.mockReturnValueOnce({ currentAge: 45, currentMonthlyIncome: 20000 });
    const onNext = vi.fn();
    render(<Step1InputForm clientId="client" initialData={{}} onNext={onNext} />);
    submit();
    expect(onNext).toHaveBeenCalledWith(
      {
        currentAge: 45,
        retirementAge: 65,
        currentGrossMonthlyIncome: undefined,
        currentMonthlyIncome: 20000,
        currentMonthlyContribution: 0,
        currentRetirementSavings: 0,
      },
      expect.anything(),
    );
  });

  it('allows a client to save a draft and continue without income or adviser assumptions', () => {
    const onNext = vi.fn(),
      onSaveDraft = vi.fn();
    const initialData = { currentAge: 45, retirementAge: 61 };
    render(
      <Step1InputForm
        intakeMode
        hideAssumptionsTab
        clientId="client"
        initialData={initialData}
        initialAssumptions={{ inflationRate: 0.04 }}
        onNext={onNext}
        onSaveDraft={onSaveDraft}
      />,
    );
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Financial position' }), { button: 0 });
    expect(screen.getByLabelText('Gross Monthly Income')).toBeTruthy();
    expect(prefill).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/Inflation Rate/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save progress' }));
    expect(onSaveDraft).toHaveBeenCalledWith(
      initialData,
      expect.objectContaining({ inflationRate: 0.04 }),
    );
    expect(onNext).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Continue to submit/ }));
    expect(onNext).toHaveBeenCalledWith(...onSaveDraft.mock.calls[0]);
  });

  it('reports a funded retirement in both future and current money with a sustainable drawdown', () => {
    const inputs = {
      currentAge: 45,
      retirementAge: 65,
      currentMonthlyIncome: 30000,
      currentGrossMonthlyIncome: 40000,
      currentMonthlyContribution: 5000,
      currentRetirementSavings: 14000000,
      otherMonthlyRetirementIncome: 1200,
    };
    const adjustments = {
      replacementRatio: 0.7,
      adviserNotes: 'Retain cash reserves for emergencies.',
    };
    const results = calculateRetirementFNA(inputs, adjustments);
    // As publish stores it: the adjustments merged into the inputs, `adjustments` empty.
    const fna = {
      id: 'plan',
      clientId: 'client',
      version: 1,
      status: 'published' as const,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-02',
      inputs: { ...inputs, ...adjustments },
      adjustments: {},
      results,
    };
    render(<RetirementFNAResultsView fna={fna} />);
    expect(screen.getByText('Capital Surplus')).toBeTruthy();
    expect(screen.getByText('Surplus')).toBeTruthy();
    expect(screen.getByText('Target (70% of gross income)')).toBeTruthy();
    expect(screen.queryByText(/Gross income was not captured/)).toBeNull();
    expect(screen.getByText(/a sustainable living annuity drawdown/)).toBeTruthy();
    expect(screen.getByText(adjustments.adviserNotes)).toBeTruthy();
    expect(screen.queryByText(/additional monthly contribution/i)).toBeNull();
  });

  it('refuses a Step 3 retirement age the client has already reached', () => {
    const inputs = { currentAge: 62, retirementAge: 65, currentGrossMonthlyIncome: 40000 };
    const onNext = vi.fn();
    render(
      <Step3ManualAdjustment
        inputs={inputs}
        calculations={calculateRetirementFNA(inputs)}
        initialAdjustments={{}}
        onNext={onNext}
        onBack={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Additional Parameters' }));
    enter(/Target Retirement Age/, '60');
    fireEvent.click(screen.getByRole('button', { name: /Next: Review/ }));
    expect(onNext).not.toHaveBeenCalled();
    expect(screen.getByText(/Retirement age must be after the current age/)).toBeTruthy();

    enter(/Target Retirement Age/, '63');
    fireEvent.click(screen.getByRole('button', { name: /Next: Review/ }));
    expect(onNext).toHaveBeenCalledWith({ retirementAge: 63 });
  });

  it('never shows a negative number of years to retirement', () => {
    const inputs = {
      currentAge: 67,
      retirementAge: 65,
      currentMonthlyIncome: 30000,
      currentGrossMonthlyIncome: 40000,
      currentMonthlyContribution: 5000,
      currentRetirementSavings: 1000000,
    };
    const results = calculateRetirementFNA(inputs);
    const stamps = { createdAt: '2026-01-01', updatedAt: '2026-01-02' };
    const fna = { id: 'p', clientId: 'c', version: 1, status: 'published' as const, ...stamps };
    render(<RetirementFNAResultsView fna={{ ...fna, inputs, adjustments: {}, results }} />);
    expect(screen.getByText('Years to Retirement:').nextElementSibling?.textContent).toBe('0');
  });
});
