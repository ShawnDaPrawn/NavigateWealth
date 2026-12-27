/** The Our Funds page's filters, order and wording for a figure. No React here. */
import type { PublicFund } from '../../shared/funds/website';
import { FUND_CURRENCY_LABEL } from '../../shared/funds/identity';

export type FundRegion = 'all' | 'onshore' | 'offshore';
export type FundSortKey = 'name' | 'y1' | 'y3' | 'si' | 'annualFee';
export interface FundSort {
  key: FundSortKey;
  /** Ascending. */
  up: boolean;
}

export interface FundFilters {
  region: FundRegion;
  /** A manager's name, or '' for every manager. */
  manager: string;
  search: string;
}

export const NO_FILTERS: FundFilters = { region: 'all', manager: '', search: '' };

/** Names and lowest fee read upwards; returns start from the highest. */
export const firstDirection = (key: FundSortKey): boolean => key === 'name' || key === 'annualFee';

const inRegion = (fund: PublicFund, region: FundRegion) =>
  region === 'all' || fund.offshore === (region === 'offshore');

/** The funds that match the manager and the search, before the onshore or offshore choice. */
export function matchingFunds(
  funds: readonly PublicFund[],
  { manager, search }: Pick<FundFilters, 'manager' | 'search'>,
): PublicFund[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return funds.filter((fund) => {
    if (manager && fund.manager !== manager) return false;
    const text = `${fund.name} ${fund.manager} ${fund.category ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** How many funds each onshore or offshore choice would show. */
export const regionCounts = (matching: readonly PublicFund[]): Record<FundRegion, number> => {
  const offshore = matching.filter((fund) => fund.offshore).length;
  return { all: matching.length, onshore: matching.length - offshore, offshore };
};

/** Quicker than localeCompare over a long list, on a phone above all. */
const inOrder = new Intl.Collator('en').compare;

/** A fund's figures show together or not at all (`figureGaps`). */
export const hasFigures = (fund: PublicFund): boolean => fund.annualFee !== null;

/**
 * Funds with figures first, then by manager and name; or by the chosen column,
 * with missing figures last either way.
 */
export function sortedFunds(funds: readonly PublicFund[], sort: FundSort | null): PublicFund[] {
  const byName = (a: PublicFund, b: PublicFund) => inOrder(a.name, b.name);
  if (!sort) {
    return [...funds].sort(
      (a, b) =>
        Number(hasFigures(b)) - Number(hasFigures(a)) ||
        inOrder(a.manager, b.manager) ||
        byName(a, b),
    );
  }
  const turn = sort.up ? 1 : -1;
  const { key } = sort;
  if (key === 'name') return [...funds].sort((a, b) => byName(a, b) * turn);
  return [...funds].sort((a, b) => {
    const [x, y] = [a[key], b[key]];
    if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
    return (x - y) * turn || byName(a, b);
  });
}

export function shownFunds(
  funds: readonly PublicFund[],
  filters: FundFilters,
  sort: FundSort | null,
): PublicFund[] {
  return sortedFunds(
    matchingFunds(funds, filters).filter((fund) => inRegion(fund, filters.region)),
    sort,
  );
}

export interface FundManager {
  name: string;
  funds: number;
}

/** Every manager by name, with how many funds each has. */
export function fundManagers(funds: readonly PublicFund[]): FundManager[] {
  const counts = new Map<string, number>();
  for (const { manager } of funds) counts.set(manager, (counts.get(manager) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, funds: count }))
    .sort((a, b) => inOrder(a.name, b.name));
}

/** "14.2%", "−2.4%", or a dash where the sheet gives none. */
export const returnText = (value: number | null): string =>
  value === null ? '–' : `${value.toFixed(1).replace('-', '−')}%`;

export const feeText = (value: number | null): string =>
  value === null ? '–' : `${value.toFixed(2)}%`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 2026" from "2026-11-30". */
export const sheetMonth = (date: string): string =>
  `${MONTHS[Number(date.slice(5, 7)) - 1] ?? ''} ${date.slice(0, 4)}`.trim();

/** "SA Multi-Asset High Equity, class A", with the currency of an offshore fund. */
export const fundDetail = (fund: PublicFund): string =>
  [
    fund.category,
    fund.shareClass && `class ${fund.shareClass}`,
    fund.offshore && FUND_CURRENCY_LABEL[fund.currency],
  ]
    .filter(Boolean)
    .join(', ');

/** "1,092", the same in every browser's language. */
export const countText = (n: number): string => n.toLocaleString('en-US');

export const fundsText = (n: number): string => `${countText(n)} ${n === 1 ? 'fund' : 'funds'}`;
