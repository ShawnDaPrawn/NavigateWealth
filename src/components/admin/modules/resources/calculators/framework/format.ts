import type { CalculatorNumberFormat } from '../../../../../../shared/calculators/types';
import { durationText } from '../../../../../../shared/calculators/maths';
import { formatCurrencyWhole } from '../../../../../../utils/currencyFormatter';

/** One number from a calculator result, as the screen and the report show it. */
export function formatCalculatorNumber(value: number, format: CalculatorNumberFormat): string {
  if (!Number.isFinite(value)) return '—';
  switch (format) {
    case 'currency':
      return formatCurrencyWhole(value);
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
