/**
 * Currency Formatting Utilities
 */

/**
 * Format number as South African Rand
 * Uses manual formatting for consistent comma-separated thousands
 * and dot-separated decimals across all platforms.
 */
export { formatCurrencyWhole as formatCurrency } from '../../../../../utils/currencyFormatter';

/**
 * Format number as percentage
 */
export function formatPercentage(value: number, decimals: number = 1): string {
  return `${value.toFixed(decimals)}%`;
}

/**
 * When the analysis was calculated: "11 Dec 2026, 16:29" (GUIDELINES §8.3
 * dates, with the time because one adviser can run two in a day).
 */
export function formatCalculatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const day = date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${day}, ${time}`;
}
