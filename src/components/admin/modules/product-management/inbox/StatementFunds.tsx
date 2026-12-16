/**
 * A statement's funds in the review (design PM-Review, "Funds"): each fund as
 * it is in the fund library, what the statement calls it, how it was matched,
 * its share and its value on record against the value on the statement.
 *
 * The funds go to the policy as one change, the product's fund table, shown
 * with the other changes above; this section is how a person checks it.
 */
import { formatCurrency } from '@/shared/formatting/format';
import { parseFundHoldings, type FundHolding } from '@/shared/funds/holdings';

import type { StatementFund } from '@/shared/integrations/statement';
import { dayText, fundMatchText, fundShares } from './inboxModel';

const rand = (value: number | null | undefined) =>
  value === null || value === undefined ? '–' : formatCurrency(Math.round(value)).slice(0, -3);

const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The fund on record that a statement's fund is: by library id, else by name. */
function onRecordFor(fund: StatementFund, onRecord: FundHolding[]): FundHolding | undefined {
  if (fund.fundId) {
    const same = onRecord.find((holding) => holding.fundId === fund.fundId);
    if (same) return same;
  }
  const key = nameKey(fund.libraryName ?? fund.printed);
  return onRecord.find((holding) => nameKey(holding.name) === key);
}

export function StatementFunds({
  funds,
  statementDate,
  onRecord,
  held,
}: {
  funds: StatementFund[];
  statementDate: string | null;
  /** The policy's fund table before this statement, when the policy was found. */
  onRecord: unknown;
  /** True when an unsure fund held the table back. */
  held: boolean;
}) {
  const recorded = parseFundHoldings(onRecord).holdings;
  const shares = fundShares(funds);
  return (
    <section className="ds-card overflow-hidden" aria-labelledby="inbox-funds">
      <div className="border-b border-nw-line px-4 py-3">
        <h2 id="inbox-funds" className="text-sm font-semibold text-nw-ink">
          Funds
          {statementDate && (
            <span className="ds-meta ml-2 font-normal">Values at {dayText(statementDate)}</span>
          )}
        </h2>
        {held && (
          <p className="ds-meta mt-0.5">
            Not proposed: a fund was read with low confidence. Check the statement, and change the
            funds on the policy by hand if they are right.
          </p>
        )}
      </div>
      <ul>
        {funds.map((fund, index) => {
          const before = onRecordFor(fund, recorded);
          return (
            <li
              key={`${fund.printed}-${index}`}
              className="grid gap-1 border-b border-nw-line-soft px-4 py-3 text-sm last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] sm:items-center sm:gap-4"
            >
              <div className="min-w-0">
                <p className="font-medium text-nw-ink">{fund.libraryName ?? fund.printed}</p>
                <p className="ds-meta">
                  Statement says “{fund.printed}”{fund.page ? `, page ${fund.page}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 sm:contents">
                <span
                  className={`ds-pill ${fund.match === 'not_in_library' ? 'warn' : fund.match === 'matched' ? 'info' : 'ok'}`}
                >
                  {fundMatchText(fund)}
                </span>
                <span className="tabular-nums text-nw-text-2">
                  {shares[index] === null ? '–' : `${shares[index]}%`}
                </span>
                <span className="tabular-nums text-nw-ink">
                  {before ? `${rand(before.value)} → ` : ''}
                  {rand(fund.value)}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="ds-meta border-t border-nw-line px-4 py-2">
        {funds.length} {funds.length === 1 ? 'fund' : 'funds'}
      </p>
    </section>
  );
}
