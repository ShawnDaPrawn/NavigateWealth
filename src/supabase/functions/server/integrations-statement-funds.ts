/**
 * A statement's funds, matched to the fund library (design PM-Review,
 * "Fund, as it is in the fund library").
 *
 * The model reads each fund on the statement (its name as printed, value and
 * share of contributions) and is shown the library's fund names, numbered from
 * 1, to say which one it is. A fund's own id is 36 characters, too long to send
 * for a library of 2,000 funds. The server decides what is kept:
 *
 *   - a name that is the same as a library fund's, ignoring case, spacing and
 *     punctuation (`fundNameKey`), is that fund: "Same name";
 *   - otherwise the model's pick counts only when it names a fund in the list
 *     and it is at least {@link FUND_MATCH_SURE} sure: "Matched, 96% sure";
 *   - anything else is kept by its printed name with no library id, which a
 *     policy's fund table allows ("Not in the fund library").
 *
 * A fund read with low confidence holds back the whole fund table: half a
 * list of funds would misstate the policy.
 *
 * @module server/integrations-statement-funds
 */
import { fundNameKey } from '../../../shared/funds/fund.ts';
import type { FundHoldings } from '../../../shared/funds/holdings.ts';
import type { LibraryFundName } from './fund-library-names.ts';
import type { StatementFund } from '../../../shared/integrations/statement.ts';

export type { StatementFund };

/** The least confidence at which the model's library pick is taken. */
export const FUND_MATCH_SURE = 0.9;

export function fundPromptLines(library: LibraryFundName[]): string[] {
  return [
    '',
    'Funds: list every fund the policy is invested in, as the statement lists them: the name as printed, its value in rand at the statement date, its share of new contributions in percent (null when not stated), the page and how sure you are.',
    'For each, libraryFund is the number of the fund below that is the same fund, or null. Choose one only when the names clearly mean the same fund and share class does not change it; matchConfidence is how sure you are of that (0 when null).',
    'Library funds (number: name):',
    ...(library.length > 0 ? library.map((fund, i) => `${i + 1}: ${fund.name}`) : ['(none)']),
  ];
}

export const FUNDS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: [
      'name',
      'value',
      'contribution',
      'page',
      'confidence',
      'libraryFund',
      'matchConfidence',
    ],
    properties: {
      name: { type: 'string' },
      value: { type: ['string', 'null'] },
      contribution: { type: ['string', 'null'] },
      page: { type: ['integer', 'null'] },
      confidence: { type: 'number' },
      libraryFund: { type: ['integer', 'null'] },
      matchConfidence: { type: 'number' },
    },
  },
} as const;

const unit = (value: unknown) => {
  const n = typeof value === 'number' ? value : 0;
  return Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
};

const amount = (value: unknown): number | null => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).replace(/[R%\s,]/g, '');
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
};

/** Match the model's fund readings to the library. */
export function sortFunds(answer: unknown, library: LibraryFundName[]): StatementFund[] {
  const byKey = new Map(library.map((fund) => [fundNameKey(fund.name), fund]));
  const funds: StatementFund[] = [];
  for (const entry of Array.isArray(answer) ? answer : []) {
    const item = (entry ?? {}) as Record<string, unknown>;
    const printed = typeof item.name === 'string' ? item.name.trim() : '';
    if (!printed) continue;
    const page =
      typeof item.page === 'number' && Number.isInteger(item.page) && item.page > 0
        ? item.page
        : null;
    const same = byKey.get(fundNameKey(printed));
    const pickConfidence = unit(item.matchConfidence);
    const picked = typeof item.libraryFund === 'number' ? library[item.libraryFund - 1] : undefined;
    const matched = same ?? (picked && pickConfidence >= FUND_MATCH_SURE ? picked : undefined);
    funds.push({
      printed,
      fundId: matched?.id ?? null,
      libraryName: matched?.name ?? null,
      match: same ? 'same_name' : matched ? 'matched' : 'not_in_library',
      matchConfidence: !same && matched ? pickConfidence : null,
      value: amount(item.value),
      contribution: amount(item.contribution),
      page,
      confidence: unit(item.confidence),
    });
  }
  return funds;
}

/** The value a `fund_table` field takes from the funds read. */
export function fundHoldingsFrom(funds: StatementFund[], asAt: string | null): FundHoldings {
  return {
    asAt,
    holdings: funds.map((fund) => ({
      fundId: fund.fundId,
      name: fund.libraryName ?? fund.printed,
      value: fund.value,
      contribution: fund.contribution,
    })),
  };
}
