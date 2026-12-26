import { fundNameKey, type Fund } from '@/shared/funds/fund';

/** The funds whose name, manager, category or ISIN has every word searched for. */
export function searchFunds(funds: readonly Fund[], search: string): Fund[] {
  const words = fundNameKey(search).split(' ').filter(Boolean);
  if (words.length === 0) return [...funds];
  return funds.filter((fund) => {
    const hay = fundNameKey(
      [fund.name, fund.manager, fund.asisaCategory, fund.isin].filter(Boolean).join(' '),
    );
    return words.every((word) => hay.includes(word));
  });
}
