/**
 * "The plan" on the adviser's client Overview: each need, what is in place,
 * what the published needs analysis recommends, and the gap. Rows come from
 * `clientOverview/planRows.ts`.
 */

import { DsButton } from '../../../../layout/page';
import { cn } from '../../../../../ui/utils';
import type { PlanRow, PlanStatus } from '../clientOverview/planRows';

const PILL: Record<PlanStatus, string> = {
  healthy: 'ok',
  review: 'warn',
  shortfall: 'bad',
  unmeasured: '',
};

export function PlanTable({ rows, onOpen }: { rows: PlanRow[]; onOpen?: () => void }) {
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby="overview-plan-title">
      <div className="ds-card-h">
        <div className="flex min-w-0 flex-col">
          <h2 id="overview-plan-title" className="ds-h2 !text-[15px]">
            The plan
          </h2>
          <span className="ds-meta">
            What is in place against what the published needs analyses recommend
          </span>
        </div>
        {onOpen && (
          <DsButton size="sm" variant="ghost" className="print:hidden" onClick={onOpen}>
            Open policy details
          </DsButton>
        )}
      </div>
      {/* The table keeps its columns and scrolls sideways on a narrow screen. */}
      <div
        className="overflow-x-auto"
        role="region"
        aria-label="The plan, scrolls sideways"
        tabIndex={0}
      >
        <table className="w-full min-w-[880px] border-collapse text-left text-[13.5px]">
          <thead>
            <tr className="border-b border-nw-line-soft text-nw-text-3">
              <th scope="col" className="w-[17%] px-5 py-2.5 text-[12px] font-semibold">
                Need
              </th>
              <th scope="col" className="w-[11%] px-3 py-2.5 text-[12px] font-semibold">
                Status
              </th>
              <th scope="col" className="w-[21%] px-3 py-2.5 text-[12px] font-semibold">
                In place
              </th>
              <th scope="col" className="w-[15%] px-3 py-2.5 text-right text-[12px] font-semibold">
                Recommended
              </th>
              <th scope="col" className="w-[13%] px-3 py-2.5 text-right text-[12px] font-semibold">
                Gap
              </th>
              <th scope="col" className="w-[23%] px-5 py-2.5 text-[12px] font-semibold">
                Needs analysis
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.need} className="border-b border-nw-line-soft last:border-b-0">
                <th scope="row" className="px-5 py-3 align-top font-semibold text-nw-ink">
                  {row.need}
                </th>
                <td className="px-3 py-3 align-top">
                  <span className={cn('ds-pill whitespace-nowrap', PILL[row.status])}>
                    {row.statusLabel}
                  </span>
                </td>
                <td className="px-3 py-3 align-top text-nw-ink">
                  <div className="flex flex-col gap-1.5">
                    <span className="tabular-nums">{row.inPlace}</span>
                    {row.coverRatio !== undefined && (
                      <span
                        className={cn('ds-meter max-w-[160px]', PILL[row.status])}
                        role="img"
                        aria-label={`${Math.round(row.coverRatio * 100)}% of the recommendation in place`}
                      >
                        <i style={{ width: `${Math.max(row.coverRatio * 100, 2)}%` }} />
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-3 py-3 text-right align-top tabular-nums text-nw-ink">
                  {row.recommended}
                </td>
                <td className="px-3 py-3 text-right align-top tabular-nums">
                  <span
                    className={cn(
                      'block',
                      row.status === 'shortfall' || row.status === 'review'
                        ? 'font-semibold text-nw-ink'
                        : 'text-nw-text-2',
                    )}
                  >
                    {row.gap}
                  </span>
                  {row.gapNote && <span className="ds-meta block">{row.gapNote}</span>}
                </td>
                <td className="px-5 py-3 align-top text-nw-text-2">{row.analysis}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
