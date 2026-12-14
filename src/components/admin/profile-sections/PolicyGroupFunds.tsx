/**
 * "Where this money is invested" (owner-approved design, 2026-12-13): the
 * funds of a group's active policies taken together, under the summary.
 *
 * On the left, one row per fund across the policies, largest first, with its
 * share of the money and its value, and the weighted annual cost above. On
 * the right, the asset mix of all of it, looking through the funds. The same
 * fund held in two policies is one row (`combineHoldings`). It shows once at
 * least two policies hold funds; with one, the policy's own Funds band says
 * the same.
 */
import {
  combineHoldings,
  holdingShare,
  holdingsTotal,
  lookThrough,
  type CombinedHoldings,
} from '@/shared/funds/holdings';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import { AssetMixList, FundBar } from './FundMix';
import { annualCostPercent, fundShare } from './fundNumbers';
import { formatPolicyDate } from './policyDate';
import { useFundLookup } from './useFundLookup';

const dateText = (iso: string) => formatPolicyDate(new Date(`${iso}T00:00:00`));

export interface PolicyGroupFundsProps<P, F> {
  /** The group's active policies. */
  policies: P[];
  /** The product's `fund_table` fields. */
  fields: F[];
  valueOf: (policy: P, field: F) => unknown;
}

/** Reads the library only for a group where two policies hold funds. */
export function PolicyGroupFunds<P, F>({ policies, fields, valueOf }: PolicyGroupFundsProps<P, F>) {
  if (fields.length === 0) return null;
  const combined = combineHoldings(
    policies.map((policy) => fields.map((field) => valueOf(policy, field))),
  );
  return combined.policies < 2 ? null : <GroupFunds combined={combined} />;
}

function GroupFunds({ combined }: { combined: CombinedHoldings }) {
  const { holdings } = combined;
  const { byId, isLoading, failed } = useFundLookup(holdings.map((holding) => holding.fundId));
  const total = holdingsTotal(holdings);
  const look = lookThrough(holdings, byId);
  const count = `${holdings.length} ${holdings.length === 1 ? 'fund' : 'funds'}`;
  const dates =
    combined.from === null || combined.to === null
      ? ''
      : combined.from === combined.to
        ? `, values at ${dateText(combined.to)}`
        : `, values from ${dateText(combined.from)} to ${dateText(combined.to)}`;

  return (
    <section
      aria-label="Where this money is invested"
      className="overflow-hidden rounded-md border border-nw-line bg-white"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-nw-line bg-nw-paper px-4 py-2.5">
        <h4 className="text-[13px] font-semibold text-nw-ink">Where this money is invested</h4>
        <p className="ds-meta">
          {total === null ? count : `${formatCurrencyWhole(total)} in ${count}`}
          {dates}
        </p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 px-4 pb-3 pt-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-nw-line pb-2 pt-2.5">
            <h5 className="text-xs font-semibold text-nw-text-2">
              By fund, across {combined.policies} policies
            </h5>
            {look && look.annualCost !== null && (
              <p className="ds-meta">Weighted annual cost {annualCostPercent(look.annualCost)}</p>
            )}
          </div>
          <ul className="text-sm">
            {holdings.map((holding) => {
              const fund = holding.fundId ? byId.get(holding.fundId) : undefined;
              const part = holdingShare(holding, total);
              return (
                <li
                  key={holding.fundId ?? `name:${holding.name}`}
                  className="grid grid-cols-[minmax(0,1fr)_88px] items-center gap-x-3 gap-y-1 border-b border-nw-line-soft py-2 last:border-b-0 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_88px]"
                >
                  <span className="min-w-0">
                    <span className="block font-medium text-nw-ink">
                      {fund?.name ?? holding.name ?? 'Unnamed fund'}
                    </span>
                    <span className="ds-meta block">
                      {fund
                        ? (fund.asisaCategory ?? '')
                        : holding.fundId && (isLoading || failed)
                          ? ''
                          : 'Not in the fund library'}
                    </span>
                  </span>
                  <span className="order-last col-span-2 flex items-center gap-3 sm:order-none sm:col-span-1">
                    {part === null ? (
                      <span className="ml-auto">–</span>
                    ) : (
                      <>
                        <FundBar value={part} label={`${fundShare(part)} of the money`} />
                        <span className="w-12 shrink-0 text-right tabular-nums">
                          {fundShare(part)}
                        </span>
                      </>
                    )}
                  </span>
                  <span className="text-right tabular-nums text-nw-ink">
                    {holding.value === null ? '–' : formatCurrencyWhole(holding.value)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="min-w-0 border-t border-nw-line-soft px-4 pb-3 pt-1.5 lg:border-l lg:border-t-0">
          <h5 className="border-b border-nw-line pb-2 pt-2.5 text-xs font-semibold text-nw-text-2">
            By asset class
          </h5>
          {look && look.coverage > 0 ? (
            <AssetMixList look={look} />
          ) : (
            <p className="ds-meta pt-2">
              {isLoading
                ? 'Loading the fund library…'
                : failed
                  ? 'The fund library could not be loaded, so the asset mix and costs are not shown.'
                  : total === null
                    ? 'Add each fund’s value to see the asset mix.'
                    : 'None of these funds has a mix in the fund library yet.'}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
