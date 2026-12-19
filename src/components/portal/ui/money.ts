/**
 * Rands as the portal shows them on screen, the same as the adviser's
 * Overview: "R 960 000", with a space that does not break.
 */
import { formatCurrencyWhole } from '@/utils/currencyFormatter';

export function rand(value: number): string {
  return formatCurrencyWhole(value)
    .replace(/^(-?)R\s?/, '$1R\u00a0')
    .replace(/,/g, '\u00a0');
}
