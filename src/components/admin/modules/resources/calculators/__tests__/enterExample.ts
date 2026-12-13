import { fireEvent, screen } from '@testing-library/react';
import {
  startsEmpty,
  type CalculatorDefinition,
  type CalculatorValues,
} from '@/shared/calculators/types';

/**
 * Types a calculator's worked example into the inputs that open empty, the
 * way an adviser enters a person's figures. An input that is not on screen
 * is skipped. For calculators whose labels are unique.
 */
export function enterExample(calculator: CalculatorDefinition<CalculatorValues>): void {
  for (const field of calculator.fields) {
    if (!startsEmpty(field)) continue;
    const input = screen.queryByLabelText(field.label);
    if (!input) continue;
    fireEvent.change(input, { target: { value: String(calculator.defaults[field.key]) } });
  }
}
