/**
 * How a calculator's numbers are written, the same on the admin screen, the
 * printed report, the scenario comparison and the public website.
 */
import type { CalculatorField, CalculatorNumberFormat } from './types.ts';
import { durationText } from './maths.ts';
import { formatCurrencyWhole } from '../../utils/currencyFormatter.ts';

/** One number from a calculator result, as the screen and the report show it. */
export function formatCalculatorNumber(value: number, format: CalculatorNumberFormat): string {
  if (!Number.isFinite(value)) return '—';
  switch (format) {
    case 'currency':
      // Rounding noise under half a rand below zero is R0, not "-R0".
      return formatCurrencyWhole(Math.round(value) === 0 ? 0 : value);
    case 'percent':
      return `${Number(value.toFixed(1))}%`;
    case 'years':
      return `${Math.round(value)} ${Math.round(value) === 1 ? 'year' : 'years'}`;
    case 'months':
      return durationText(value);
    default:
      return String(Math.round(value));
  }
}

/** "year" for exactly one, "years" otherwise. Units are written in the plural. */
function unitWord(unit: string, value: unknown): string {
  return value === 1 && unit.endsWith('s') ? unit.slice(0, -1) : unit;
}

/** One input as the report and the scenario comparison show it. */
export function formatCalculatorInput(field: CalculatorField, value: unknown): string {
  if (field.kind === 'currency' && typeof value === 'number') {
    return formatCalculatorNumber(value, 'currency');
  }
  if (field.kind === 'percent' && typeof value === 'number') {
    return `${Number(value.toFixed(2))}%`;
  }
  if (field.kind === 'toggle') return value === true ? 'Yes' : 'No';
  if (field.kind === 'select') {
    return field.options?.find((option) => option.value === value)?.label ?? String(value);
  }
  return field.unit ? `${String(value)} ${unitWord(field.unit, value)}` : String(value);
}
