/**
 * Tax on a lump sum from a retirement fund. Pure.
 *
 * Lump sums are taxed on their own tables, apart from other income, and
 * cumulatively: the table is applied to this lump sum plus the taxable lump
 * sums taken before, and the tax the same table gives on the earlier ones is
 * taken off. So a tax-free band used once is not there a second time.
 */
import { TAX_YEAR, type TaxBracket } from './taxYear';

function onTable(table: ReadonlyArray<TaxBracket>, amount: number): number {
  if (!(amount > 0)) return 0;
  let found = table[0];
  for (const bracket of table) if (amount >= bracket.threshold) found = bracket;
  return found.base + (amount - found.threshold) * found.rate;
}

function cumulative(table: ReadonlyArray<TaxBracket>, lumpSum: number, earlier: number): number {
  const before = Math.max(0, earlier);
  return onTable(table, before + Math.max(0, lumpSum)) - onTable(table, before);
}

/** Tax on a lump sum taken at retirement, death or retrenchment. */
export function retirementLumpSumTax(lumpSum: number, earlierLumpSums = 0): number {
  return cumulative(TAX_YEAR.retirementLumpSums.retirementTable, lumpSum, earlierLumpSums);
}

/** Tax on a lump sum taken on resignation or withdrawn before retirement. */
export function withdrawalLumpSumTax(lumpSum: number, earlierLumpSums = 0): number {
  return cumulative(TAX_YEAR.retirementLumpSums.withdrawalTable, lumpSum, earlierLumpSums);
}

/** What is left of the tax-free band at retirement after earlier lump sums. */
export function taxFreeRetirementLumpSumLeft(earlierLumpSums = 0): number {
  const band = TAX_YEAR.retirementLumpSums.retirementTable[1].threshold;
  return Math.max(0, band - Math.max(0, earlierLumpSums));
}
