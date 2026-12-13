/**
 * The Funds band of a policy schedule (owner-approved design, 2026-12-13).
 *
 * On the left, one row per fund the policy holds: its name and ASISA
 * category, its share of the policy, its value, its share of new
 * contributions and its annual cost, with the totals and the weighted cost
 * underneath. On the right, the policy's asset mix looking through the funds,
 * from each fund's latest fact sheet in the fund library (`lookThrough`).
 *
 * Mix and cost always come from the library, never from the policy, so a new
 * fact sheet updates every policy that holds the fund. A fund that is not in
 * the library is listed but left out of the look-through, and the band says
 * how much of the value the mix stands for.
 */
import { ASSET_CLASSES, ASSET_CLASS_LABEL } from '@/shared/funds/fund';
import {
  contributionTotal,
  holdingShare,
  holdingsTotal,
  lookThrough,
  parseFundHoldings,
} from '@/shared/funds/holdings';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import { formatPolicyDate } from './policyDate';
import { useFundLookup } from './useFundLookup';

/** 50%, 40.3%: up to one decimal. */
const share = (value: number) => `${Number(value.toFixed(1))}%`;
/** 80.6%: always one decimal, so the mix lines up. */
const mixPct = (value: number) => `${value.toFixed(1)}%`;
const cost = (value: number) => `${value.toFixed(2)}%`;

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <span
      className="block h-1.5 w-full overflow-hidden rounded-full bg-nw-line-soft"
      role="img"
      aria-label={label}
    >
      <span
        className="block h-full rounded-full bg-nw-ink"
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </span>
  );
}

export function PolicyFunds({ value, archived }: { value: unknown; archived?: boolean }) {
  const { byId, isLoading, failed } = useFundLookup();
  const { asAt, holdings } = parseFundHoldings(value);
  if (holdings.length === 0) return null;

  const total = holdingsTotal(holdings);
  const contributions = contributionTotal(holdings);
  const look = lookThrough(holdings, byId);
  const asAtDate = asAt ? new Date(`${asAt}T00:00:00`) : null;
  const tone = archived ? 'text-gray-500' : '';

  return (
    <section
      aria-label="Funds"
      className={`grid grid-cols-1 border-t border-nw-line-soft lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] ${tone}`}
    >
      <div className="min-w-0 px-4 pb-3 pt-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-nw-line pb-2 pt-2.5">
          <h5 className="text-xs font-semibold text-nw-text-2">Funds</h5>
          {asAtDate && <p className="ds-meta">Values at {formatPolicyDate(asAtDate)}</p>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-xs font-semibold text-nw-text-2">
                <th scope="col" className="py-2 pr-3 text-left font-semibold">
                  Fund
                </th>
                <th scope="col" className="w-[150px] py-2 pr-3 text-right font-semibold">
                  Share of policy
                </th>
                <th scope="col" className="w-[100px] py-2 pr-3 text-right font-semibold">
                  Value
                </th>
                <th scope="col" className="w-[110px] py-2 pr-3 text-right font-semibold">
                  New contributions
                </th>
                <th scope="col" className="w-[84px] py-2 text-right font-semibold">
                  Annual cost
                </th>
              </tr>
            </thead>
            <tbody>
              {holdings.map((holding, index) => {
                const fund = holding.fundId ? byId.get(holding.fundId) : undefined;
                const part = holdingShare(holding, total);
                return (
                  <tr key={index} className="border-t border-nw-line-soft align-middle">
                    <td className="py-2 pr-3">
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
                    </td>
                    <td className="py-2 pr-3">
                      {part === null ? (
                        <span className="block text-right">–</span>
                      ) : (
                        <span className="flex items-center gap-3">
                          <Bar value={part} label={`${share(part)} of the policy`} />
                          <span className="w-12 shrink-0 text-right tabular-nums">
                            {share(part)}
                          </span>
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right font-semibold tabular-nums text-nw-ink">
                      {holding.value === null ? '–' : formatCurrencyWhole(holding.value)}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {holding.contribution === null ? '–' : share(holding.contribution)}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {fund && fund.annualCost !== null ? cost(fund.annualCost) : '–'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-nw-ink font-semibold text-nw-ink">
                <td className="py-2 pr-3">
                  {holdings.length} {holdings.length === 1 ? 'fund' : 'funds'}
                </td>
                <td className="py-2 pr-3 text-right tabular-nums">{total ? '100%' : '–'}</td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {total === null ? '–' : formatCurrencyWhole(total)}
                </td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {contributions === null ? '–' : share(contributions)}
                </td>
                <td className="py-2 text-right tabular-nums">
                  {look && look.annualCost !== null ? cost(look.annualCost) : '–'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className="min-w-0 border-t border-nw-line-soft px-4 pb-3 pt-1.5 lg:border-l lg:border-t-0">
        <h5 className="border-b border-nw-line pb-2 pt-2.5 text-xs font-semibold text-nw-text-2">
          Asset mix, looking through the funds
        </h5>
        {look && look.coverage > 0 ? (
          <>
            <dl className="text-sm">
              {[
                ...ASSET_CLASSES.map((key) => [ASSET_CLASS_LABEL[key], look.mix[key]] as const),
                ['Offshore', look.offshore] as const,
              ].map(([label, figure]) => (
                <div
                  key={label}
                  className="grid grid-cols-[76px_minmax(0,1fr)_52px] items-center gap-3 border-b border-nw-line-soft py-2 last:border-b-0"
                >
                  <dt className="text-nw-text-2">{label}</dt>
                  <dd className="contents">
                    <Bar
                      value={figure ?? 0}
                      label={`${label} ${figure === null ? 'unknown' : mixPct(figure)}`}
                    />
                    <span className="text-right tabular-nums text-nw-ink">
                      {figure === null ? '–' : mixPct(figure)}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="ds-meta mt-2">
              From each fund&rsquo;s latest fact sheet in the fund library.
              {look.coverage < 99.5 &&
                ` Covers ${share(look.coverage)} of the value: funds without a mix in the library are left out.`}
            </p>
          </>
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
    </section>
  );
}
