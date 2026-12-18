/**
 * "Portfolio" on the adviser's client Overview: every policy, grouped by its
 * kind with each group's monthly cost, then the total. Rows come from
 * `clientOverview/portfolioRows.ts`.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { policySchemasQueryOptions } from '../../../../../../shared/api/clientPolicies';
import { DsButton } from '../../../../layout/page';
import { fmt, fmtDate } from '../clientOverview/format';
import { portfolioRows, type PortfolioRow } from '../clientOverview/portfolioRows';
import type { SchemaField } from '../clientOverview/policyFields';
import type { ClientOverviewData } from '../clientOverview/useClientOverviewData';

const money = (n: number) => fmt(Math.round(n)).replace('R ', 'R\u00a0');

/** The rows arrive sorted by kind; consecutive rows of a kind form a group. */
function grouped(rows: PortfolioRow[]): { category: string; rows: PortfolioRow[] }[] {
  const groups: { category: string; rows: PortfolioRow[] }[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && last.category === row.category) last.rows.push(row);
    else groups.push({ category: row.category, rows: [row] });
  }
  return groups;
}

const premiumOf = (rows: PortfolioRow[]) => rows.reduce((sum, r) => sum + (r.premium ?? 0), 0);

export function PortfolioCard({
  overview,
  onOpen,
  title = 'Portfolio',
  openLabel = 'Open policy details',
  empty = 'Policies added on the Policy details tab appear here.',
}: {
  overview: ClientOverviewData;
  onOpen?: () => void;
  title?: string;
  openLabel?: string;
  /** What the card says with no policies on record. */
  empty?: string;
}) {
  const schemas = useQuery(policySchemasQueryOptions());
  const rows = useMemo(
    () =>
      portfolioRows(
        overview.allPolicies,
        (schemas.data ?? {}) as unknown as Record<string, SchemaField[]>,
      ),
    [overview.allPolicies, schemas.data],
  );
  const total = premiumOf(rows);
  const meta =
    rows.length === 0
      ? 'No policies on record'
      : `${rows.length} ${rows.length === 1 ? 'policy' : 'policies'} · ${money(total)} a month`;
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby="overview-portfolio-title">
      <div className="ds-card-h">
        <div className="flex min-w-0 flex-col">
          <h2 id="overview-portfolio-title" className="ds-h2 !text-[15px]">
            {title}
          </h2>
          <span className="ds-meta">{meta}</span>
        </div>
        {onOpen && (
          <DsButton
            size="sm"
            variant="ghost"
            className="min-h-[44px] print:hidden"
            onClick={onOpen}
          >
            {openLabel}
          </DsButton>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="ds-card-b ds-meta">{empty}</p>
      ) : (
        <div>
          {/* On a phone the cover or value moves under the policy name, so
              nothing scrolls out of sight. */}
          <table className="w-full border-collapse text-left text-[13.5px]">
            <thead className="sr-only">
              <tr>
                <th scope="col">Policy</th>
                <th scope="col" className="hidden sm:table-cell">
                  Cover or value
                </th>
                <th scope="col">Premium a month</th>
              </tr>
            </thead>
            {grouped(rows).map((group) => (
              <tbody key={group.category}>
                <tr className="bg-nw-paper-3">
                  <th
                    scope="colgroup"
                    className="border-y border-nw-line-soft px-5 py-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-nw-muted"
                  >
                    {group.category}
                  </th>
                  <td className="hidden border-y border-nw-line-soft sm:table-cell" />
                  <td className="border-y border-nw-line-soft px-5 py-2 text-right text-[12px] tabular-nums text-nw-muted">
                    {premiumOf(group.rows) > 0 ? `${money(premiumOf(group.rows))} pm` : ''}
                  </td>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row.id} className="border-t border-nw-line-soft first:border-t-0">
                    <th scope="row" className="py-3 pl-5 pr-3 align-top font-normal">
                      <span className="block font-semibold text-nw-ink">{row.name}</span>
                      {row.coverOrValue !== '—' && (
                        <span className="block tabular-nums text-nw-ink sm:hidden">
                          {row.coverOrValue}
                        </span>
                      )}
                      <span className="ds-meta block">
                        {[row.number, `updated ${fmtDate(row.updatedAt)}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </th>
                    <td className="hidden px-3 py-3 text-right align-top tabular-nums text-nw-ink sm:table-cell">
                      {row.coverOrValue}
                    </td>
                    <td className="w-[110px] py-3 pl-3 pr-5 text-right align-top tabular-nums text-nw-ink">
                      {row.premium === null ? (
                        <span className="text-nw-muted">No premium</span>
                      ) : (
                        money(row.premium)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr className="border-t border-nw-line font-semibold text-nw-ink">
                <td className="py-3 pl-5 pr-3">Total a month</td>
                <td className="hidden sm:table-cell" />
                <td className="py-3 pl-3 pr-5 text-right tabular-nums">{money(total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
