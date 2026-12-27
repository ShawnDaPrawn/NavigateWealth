import { expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@/test/utils';
import type { RiskCalculations, Override } from '../../types';
import { Step3ManualAdjustment } from '../Step3ManualAdjustment';

const need = { netShortfall: 1000 };
const calculations = {
  life: need,
  disability: need,
  severeIllness: { netShortfall: 0 },
  incomeProtection: { temporary: need, permanent: need },
} as RiskCalculations;
const life: Override = {
  originalValue: 1000,
  overrideValue: 750,
  reason: 'Client budget',
  classification: 'Affordability Constraint',
  overriddenAt: '2026-06-01T12:00:00Z',
  overriddenBy: 'Sam',
};

it('warns above a 20% change and removes only the requested adjustment', () => {
  const onNext = vi.fn();
  const initialAdjustments = {
    life,
    disability: { ...life, overrideValue: 1200 },
    severeIllness: { ...life, originalValue: 0, overrideValue: 100 },
  };
  render(
    <Step3ManualAdjustment {...{ initialAdjustments, calculations, onNext }} onBack={vi.fn()} />,
  );
  expect(screen.getByText('-25.0%')).toBeTruthy();
  expect(screen.getByText('+20.0%')).toBeTruthy();
  expect(screen.getByText('0.0%')).toBeTruthy();
  expect(screen.getAllByText(/differs significantly/)).toHaveLength(1);
  fireEvent.click(screen.getAllByText('Reset')[0]);
  expect(screen.queryByText(/differs significantly/)).toBeNull();
  fireEvent.click(screen.getByText(/Review & publish/));
  expect(onNext).toHaveBeenCalledWith({
    disability: initialAdjustments.disability,
    severeIllness: initialAdjustments.severeIllness,
  });
});

it('requires a detailed justification and keeps the calculated need alongside the correction', () => {
  const onNext = vi.fn();
  const onBack = vi.fn();
  render(
    <Step3ManualAdjustment
      initialAdjustments={{ life }}
      calculations={calculations}
      onNext={onNext}
      onBack={onBack}
      adviserName="Kim"
    />,
  );
  fireEvent.click(screen.getByText('Edit'));
  const reason = screen.getByLabelText(/Reason/);
  fireEvent.change(reason, { target: { value: '   short   ' } });
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save Override' });
  expect(save.disabled).toBe(true);
  fireEvent.change(reason, { target: { value: '  Revised monthly budget  ' } });
  fireEvent.change(screen.getByLabelText(/Override Value/), { target: { value: '900' } });
  fireEvent.click(save);
  expect(screen.getByText('-10.0%')).toBeTruthy();
  fireEvent.click(screen.getByText(/Review & publish/));
  expect(onNext).toHaveBeenCalledWith({
    life: expect.objectContaining({
      originalValue: 1000,
      overrideValue: 900,
      overriddenBy: 'Kim',
      reason: 'Revised monthly budget',
      classification: life.classification,
    }),
  });
  // Looking back at the calculation must not undo the correction.
  fireEvent.click(screen.getByRole('button', { name: /^Back/ }));
  expect(onBack).toHaveBeenCalledWith(onNext.mock.calls[0][0]);
});
