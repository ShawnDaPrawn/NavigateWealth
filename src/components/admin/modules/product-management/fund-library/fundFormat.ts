/** How the fund library writes a fact sheet date, a percentage and the monthly check. */
import { dayLabel } from '@/shared/funds/factSheet';
import type { FactSheetCheck, Fund } from '@/shared/funds/fund';
import { FUND_CURRENCY_LABEL, isOffshoreFund } from '@/shared/funds/identity';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sep 2026" from "2026-09-30". */
export function factSheetLabel(date: string | null): string {
  if (!date) return 'No fact sheet';
  const [year, month] = date.split('-');
  return `${MONTHS[Number(month) - 1] ?? ''} ${year}`.trim();
}

/** "SA Equity General, rand", or the manager and category still to add. */
export function fundSubtitle(fund: Fund): string {
  const currency = FUND_CURRENCY_LABEL[fund.currency];
  return [
    fund.asisaCategory ?? 'No category',
    // "Rand" reads as a common noun mid-line; the others keep their capital.
    isOffshoreFund(fund) ? currency : currency.toLowerCase(),
  ].join(', ');
}

/** Up to `decimals` places, no trailing zeros: 62%, 62.5%, 1.42%. */
export const pct = (value: number | null, decimals = 1) =>
  value === null ? '—' : `${Number(value.toFixed(decimals))}%`;

/** An annual cost: two decimals, or three when the fact sheet gives three. 1.20%, 1.425%. */
export const costPct = (value: number | null) =>
  value === null
    ? '—'
    : `${value.toFixed(Number(value.toFixed(3)) === Number(value.toFixed(2)) ? 2 : 3)}%`;

/** The monthly check's last look in a few words: "Held for you, 16 Dec 2026". */
export function checkLabel(check: FactSheetCheck | null): string {
  if (!check) return '';
  const day = dayLabel(check.at.slice(0, 10));
  switch (check.result) {
    case 'updated':
      return `Updated ${day}`;
    case 'waiting':
      return `New figures, ${day}`;
    case 'current':
      return `Checked ${day}`;
    case 'held':
      return `Held for you, ${day}`;
    case 'failed':
      return `Could not read it, ${day}`;
    case 'link_only':
      return 'Link only';
  }
}

/** A look an admin should follow up: figures held back, or a sheet that could not be read. */
export const needsLook = (check: FactSheetCheck | null) =>
  check?.result === 'held' || check?.result === 'failed';
