/** How the fund library writes a fact sheet date and a percentage. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sep 2026" from "2026-09-30". */
export function factSheetLabel(date: string | null): string {
  if (!date) return 'No fact sheet';
  const [year, month] = date.split('-');
  return `${MONTHS[Number(month) - 1] ?? ''} ${year}`.trim();
}

/** Up to `decimals` places, no trailing zeros: 62%, 62.5%, 1.42%. */
export const pct = (value: number | null, decimals = 1) =>
  value === null ? '—' : `${Number(value.toFixed(decimals))}%`;

/** An annual cost: two decimals, or three when the fact sheet gives three. 1.20%, 1.425%. */
export const costPct = (value: number | null) =>
  value === null
    ? '—'
    : `${value.toFixed(Number(value.toFixed(3)) === Number(value.toFixed(2)) ? 2 : 3)}%`;
