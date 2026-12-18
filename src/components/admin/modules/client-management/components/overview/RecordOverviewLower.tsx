/**
 * The lower half of the Overview on the adviser's client page (design board
 * "Admin client overview tab"): the portfolio beside net worth, then health
 * indicators, family and documents, then recent activity. Every card is open;
 * nothing hides behind a row to click.
 *
 * The charts and the needs analyses' own cards, which the board leaves out,
 * stay reachable in two closed rows at the foot.
 */

import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { policySchemasQueryOptions } from '../../../../../../shared/api/clientPolicies';
import { api } from '../../../../../../utils/api';
import { DsButton } from '../../../../layout/page';
import { cn } from '../../../../../ui/utils';
import { calcAge, fmt, fmtDate, fmtDateTime } from '../clientOverview/format';
import { INITIAL_ACTIVITY_COUNT } from '../clientOverview/activity';
import { portfolioRows } from '../clientOverview/portfolioRows';
import type { SchemaField } from '../clientOverview/policyFields';
import type { ClientOverviewData } from '../clientOverview/useClientOverviewData';
import type { KPIStatus } from '../../constants';
import type { NetWorthSnapshotData } from './NetWorthHistory';
import { OverviewPanel, OverviewPanels } from './OverviewPanel';
import { KPISummaryTable } from './KPISummaryTable';
import {
  AssetAllocationChart,
  CashflowWaterfallChart,
  InsuranceCoverageChart,
} from './OverviewCharts';
import { CategoryPolicyKPIs } from './CategoryPolicyKPIs';
import { FNAStatusCard } from './FNAStatusCard';

type Overview = ClientOverviewData;

/** Whole rands, with "R" held to its amount by a no-break space. */
const money = (n: number) => fmt(Math.round(n)).replace('R ', 'R\u00a0');

const TH = 'px-3 py-2.5 text-[12px] font-semibold';
const ROW =
  'flex min-h-[44px] items-center gap-3 border-b border-nw-line-soft px-5 py-2.5 last:border-b-0';

function CardHead({
  title,
  meta,
  action,
  id,
}: {
  title: string;
  meta?: string;
  action?: ReactNode;
  id: string;
}) {
  return (
    <div className="ds-card-h">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
        <h2 id={id} className="ds-h2 !text-[15px]">
          {title}
        </h2>
        {meta && <span className="ds-meta">{meta}</span>}
      </div>
      {action}
    </div>
  );
}

// ── Portfolio summary ────────────────────────────────────────────────────

function PortfolioCard({ overview, onOpen }: { overview: Overview; onOpen?: () => void }) {
  const schemas = useQuery(policySchemasQueryOptions());
  const rows = useMemo(
    () =>
      portfolioRows(
        overview.allPolicies,
        (schemas.data ?? {}) as unknown as Record<string, SchemaField[]>,
      ),
    [overview.allPolicies, schemas.data],
  );
  const total = rows.reduce((sum, row) => sum + (row.premium ?? 0), 0);
  const meta =
    rows.length === 0
      ? 'No policies on record'
      : `${rows.length} ${rows.length === 1 ? 'policy' : 'policies'} · ${money(total)} a month`;
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby="overview-portfolio-title">
      <CardHead
        id="overview-portfolio-title"
        title="Portfolio summary"
        meta={meta}
        action={
          onOpen && (
            <DsButton size="sm" variant="ghost" className="print:hidden" onClick={onOpen}>
              Open policy details
            </DsButton>
          )
        }
      />
      {rows.length === 0 ? (
        <p className="ds-card-b ds-meta">Add policies on the Policy details tab.</p>
      ) : (
        <div
          className="overflow-x-auto"
          role="region"
          aria-label="Portfolio summary, scrolls sideways"
          tabIndex={0}
        >
          <table className="w-full min-w-[640px] border-collapse text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-nw-line-soft text-nw-text-3">
                <th scope="col" className={cn(TH, 'w-[34%] pl-5')}>
                  Policy
                </th>
                <th scope="col" className={cn(TH, 'w-[17%]')}>
                  Category
                </th>
                <th scope="col" className={cn(TH, 'w-[20%] text-right')}>
                  Cover or value
                </th>
                <th scope="col" className={cn(TH, 'w-[14%] text-right')}>
                  Premium
                </th>
                <th scope="col" className={cn(TH, 'w-[15%] pr-5')}>
                  Updated
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-nw-line-soft">
                  <th scope="row" className="py-2.5 pl-5 pr-3 align-top font-normal">
                    <span className="block font-semibold text-nw-ink">{row.name}</span>
                    {row.number && <span className="ds-meta block">{row.number}</span>}
                  </th>
                  <td className="px-3 py-2.5 align-top text-nw-text-2">{row.category}</td>
                  <td className="px-3 py-2.5 text-right align-top tabular-nums text-nw-ink">
                    {row.coverOrValue}
                  </td>
                  <td className="px-3 py-2.5 text-right align-top tabular-nums text-nw-ink">
                    {row.premium === null ? 'None' : money(row.premium)}
                  </td>
                  <td className="ds-meta whitespace-nowrap py-2.5 pl-3 pr-5 align-top tabular-nums">
                    {fmtDate(row.updatedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold text-nw-ink">
                <td className="py-2.5 pl-5 pr-3">Total</td>
                <td />
                <td />
                <td className="px-3 py-2.5 text-right tabular-nums">{money(total)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

// ── Net worth ────────────────────────────────────────────────────────────

const ASSET_SHADES = ['#0D1626', '#5E6676', '#8C8577', '#D3CCBF'];

interface AssetLine {
  id: string;
  name?: string;
  type?: string;
  value?: number;
}
interface DebtLine {
  id: string;
  name?: string;
  type?: string;
  outstandingBalance?: number;
  monthlyPayment?: number;
  interestRate?: number;
}

/** The saved snapshots as a line, oldest first; null until two are saved. */
function sparkline(snapshots: NetWorthSnapshotData[]): string | null {
  const points = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
  if (points.length < 2) return null;
  const values = points.map((s) => s.netWorth);
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * 312;
      const y = 56 - ((v - min) / span) * 48;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

function NetWorthCard({ overview, clientId }: { overview: Overview; clientId: string }) {
  const queryClient = useQueryClient();
  const key = ['net-worth-snapshots', clientId];
  const snapshots = useQuery({
    queryKey: key,
    queryFn: async () => {
      const data = await api.get<{ success?: boolean; snapshots?: NetWorthSnapshotData[] }>(
        `/net-worth-snapshots/${clientId}`,
      );
      return Array.isArray(data?.snapshots) ? data.snapshots : [];
    },
  });
  const assets = (overview.p?.assets ?? []) as AssetLine[];
  const debts = (overview.p?.liabilities ?? []) as DebtLine[];
  const save = useMutation({
    mutationFn: () =>
      api.post(`/net-worth-snapshots/${clientId}`, {
        totalAssets: overview.totalAssets,
        totalLiabilities: overview.totalLiabilities,
        netWorth: overview.netWorth,
        policyCount: overview.allPolicies.length,
        monthlyPremiums: overview.totalAllPremiums,
        retirementValue: overview.retirementCurrentValue,
        investmentValue: overview.investmentCurrentValue,
        assetBreakdown: assets.map((a) => ({
          type: a.type || 'Other',
          value: Number(a.value) || 0,
        })),
        liabilityBreakdown: debts.map((l) => ({
          type: l.type || 'Other',
          balance: Number(l.outstandingBalance) || 0,
        })),
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const line = sparkline(snapshots.data ?? []);
  const shares = assets
    .map((a) => Number(a.value) || 0)
    .map((v) => (overview.totalAssets > 0 ? (v / overview.totalAssets) * 100 : 0));
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby="overview-net-worth-title">
      <CardHead
        id="overview-net-worth-title"
        title="Net worth"
        action={
          <DsButton
            size="sm"
            className="print:hidden"
            disabled={save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? 'Saving' : 'Save snapshot'}
          </DsButton>
        }
      />
      <div className="ds-card-b flex flex-col gap-4">
        {line ? (
          <svg
            viewBox="0 0 320 64"
            className="h-16 w-full"
            role="img"
            aria-label={`Net worth over ${snapshots.data?.length ?? 0} saved snapshots`}
          >
            <path d={line} fill="none" stroke="#0D1626" strokeWidth="2" strokeLinecap="round" />
            <path d="M0 63.5H320" stroke="#E2DDD3" />
          </svg>
        ) : (
          <p className="ds-meta">
            {snapshots.isPending
              ? 'Loading saved snapshots…'
              : 'Save a snapshot now and again to see net worth over time.'}
          </p>
        )}
        {save.isError && (
          <p className="ds-meta text-nw-bad">The snapshot was not saved. Try again.</p>
        )}
        <div className="flex flex-col gap-2">
          <div className="flex justify-between">
            <span className="ds-lbl">Assets</span>
            <span className="font-semibold tabular-nums text-nw-ink">
              {money(overview.totalAssets)}
            </span>
          </div>
          {overview.totalAssets > 0 && (
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-[3px]" aria-hidden="true">
              {shares.map((share, i) => (
                <span
                  key={assets[i].id ?? i}
                  style={{
                    width: `${share}%`,
                    background: ASSET_SHADES[Math.min(i, ASSET_SHADES.length - 1)],
                  }}
                />
              ))}
            </div>
          )}
          {assets.length === 0 && <span className="ds-meta">No assets recorded.</span>}
          {assets.map((a, i) => (
            <div key={a.id ?? i} className="flex justify-between gap-3 text-[13px]">
              <span className="min-w-0 break-words">{a.name || a.type}</span>
              <span className="tabular-nums">{money(Number(a.value) || 0)}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2 border-t border-nw-line-soft pt-4">
          <div className="flex justify-between">
            <span className="ds-lbl">Liabilities</span>
            <span className="font-semibold tabular-nums text-nw-ink">
              {money(overview.totalLiabilities)}
            </span>
          </div>
          {debts.length === 0 && <span className="ds-meta">No debt recorded.</span>}
          {debts.map((l, i) => (
            <div key={l.id ?? i} className="flex justify-between gap-3 text-[13px]">
              <span className="flex min-w-0 flex-col">
                {l.name || l.type}
                {(l.monthlyPayment ?? 0) > 0 && (
                  <span className="ds-meta">
                    {money(Number(l.monthlyPayment))} pm
                    {(l.interestRate ?? 0) > 0 ? ` at ${l.interestRate}%` : ''}
                  </span>
                )}
              </span>
              <span className="tabular-nums">{money(Number(l.outstandingBalance) || 0)}</span>
            </div>
          ))}
          {overview.totalMonthlyDebt > 0 && (
            <div className="flex justify-between gap-3 text-[13px] font-semibold text-nw-ink">
              <span>Monthly debt obligations</span>
              <span className="tabular-nums">{money(overview.totalMonthlyDebt)}</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

// ── Health, family, documents ────────────────────────────────────────────

const HEALTH_LABEL: Record<string, string> = {
  dti: 'Debt to income',
  savings_rate: 'Retirement saving rate',
  emergency_fund: 'Emergency fund',
  insurance_coverage: 'Insurance coverage',
  retirement_progress: 'Retirement progress',
};

const HEALTH_PILL: Record<KPIStatus, { tone: string; label: string }> = {
  good: { tone: 'ok', label: 'Healthy' },
  caution: { tone: 'warn', label: 'Review' },
  gap: { tone: 'bad', label: 'Shortfall' },
  'no-data': { tone: '', label: 'No data' },
};

function HealthCard({ overview }: { overview: Overview }) {
  const rows = Object.keys(HEALTH_LABEL).map((id) => ({
    id,
    kpi: overview.kpiValues.find((k) => k.id === id),
  }));
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby="overview-health-title">
      <CardHead id="overview-health-title" title="Health indicators" />
      {rows.map(({ id, kpi }) => {
        const pill = HEALTH_PILL[kpi?.status ?? 'no-data'];
        return (
          <div key={id} className={ROW}>
            <span className="flex-1">{HEALTH_LABEL[id]}</span>
            {kpi && kpi.status !== 'no-data' && (
              <span className="font-semibold tabular-nums text-nw-ink">{kpi.displayValue}</span>
            )}
            <span className={cn('ds-pill', pill.tone)}>{pill.label}</span>
          </div>
        );
      })}
    </section>
  );
}

interface FamilyMember {
  id: string;
  fullName: string;
  relationship?: string;
  dateOfBirth?: string;
  isFinanciallyDependent?: boolean;
  isIncludedInEstatePlanning?: boolean;
}

function FamilyCard({ overview }: { overview: Overview }) {
  const members = (overview.p?.familyMembers ?? []) as FamilyMember[];
  const dependent = members.filter((m) => m.isFinanciallyDependent).length;
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby="overview-family-title">
      <CardHead
        id="overview-family-title"
        title="Dependants and family"
        meta={members.length > 0 ? `${dependent} financially dependent` : undefined}
      />
      {members.length === 0 && (
        <p className="ds-card-b ds-meta">Add family on the Personal details tab.</p>
      )}
      {members.map((m) => {
        const age = calcAge(m.dateOfBirth);
        return (
          <div key={m.id} className={cn(ROW, 'flex-wrap')}>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold text-nw-ink">{m.fullName}</span>
              <span className="ds-meta">
                {[m.relationship, age !== null ? String(age) : null].filter(Boolean).join(' · ')}
              </span>
            </span>
            {m.isFinanciallyDependent && <span className="ds-pill info">Dependent</span>}
            {m.isIncludedInEstatePlanning && <span className="ds-pill">Estate plan</span>}
          </div>
        );
      })}
    </section>
  );
}

/**
 * Identity, address, bank and income papers first, as on the board; the
 * policy schedules and needs analyses (which "The plan" already covers) open
 * with "Show all".
 */
function DocumentsCard({ overview }: { overview: Overview }) {
  const [showAll, setShowAll] = useState(false);
  const docs = overview.documentChecklist.filter((d) => d.status !== 'not-applicable');
  const onFile = docs.filter((d) => d.status === 'available').length;
  const kyc = docs.filter((d) => d.category === 'fica' || d.category === 'income');
  const shown = showAll || kyc.length === 0 ? docs : kyc;
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby="overview-docs-title">
      <CardHead
        id="overview-docs-title"
        title="Documents and compliance"
        action={
          docs.length > 0 ? (
            <span className="ds-pill">
              {onFile} of {docs.length} on file
            </span>
          ) : undefined
        }
      />
      {shown.map((doc) => (
        <div key={doc.id} className={ROW}>
          <span className="flex min-w-0 flex-1 flex-col">
            {doc.label}
            {doc.detail && <span className="ds-meta">{doc.detail}</span>}
          </span>
          <span className={cn('ds-pill', doc.status === 'available' ? 'ok' : 'warn')}>
            {doc.status === 'available' ? 'On file' : 'Missing'}
          </span>
        </div>
      ))}
      {kyc.length > 0 && docs.length > kyc.length && (
        <div className="border-t border-nw-line-soft px-4 py-2.5 print:hidden">
          <DsButton size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show fewer' : `Show all ${docs.length}`}
          </DsButton>
        </div>
      )}
    </section>
  );
}

// ── Recent activity ──────────────────────────────────────────────────────

function ActivityCard({ overview }: { overview: Overview }) {
  const events = overview.enrichedActivityEvents;
  const more = events.length > INITIAL_ACTIVITY_COUNT;
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby="overview-activity-title">
      <CardHead
        id="overview-activity-title"
        title="Recent activity"
        action={
          more && (
            <DsButton
              size="sm"
              variant="ghost"
              className="print:hidden"
              onClick={() => overview.setActivityExpanded(!overview.activityExpanded)}
            >
              {overview.activityExpanded ? 'Show fewer' : `Show all ${events.length} events`}
            </DsButton>
          )
        }
      />
      {overview.loadingActivity ? (
        <p className="ds-card-b ds-meta">Loading activity…</p>
      ) : events.length === 0 ? (
        <p className="ds-card-b ds-meta">No activity recorded yet.</p>
      ) : (
        overview.visibleEvents.map((event) => (
          <div key={event.id} className={cn(ROW, 'flex-wrap sm:flex-nowrap')}>
            <span
              className="ds-meta shrink-0 tabular-nums sm:w-[120px]"
              title={fmtDateTime(event.timestamp)}
            >
              {fmtDate(event.timestamp)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="font-semibold text-nw-ink">{event.label}</span>
              {event.detail && <span className="text-nw-text-2">: {event.detail}</span>}
            </span>
            {event.success === false && <span className="ds-pill bad">Failed</span>}
          </div>
        ))
      )}
    </section>
  );
}

// ── The two closed rows at the foot ──────────────────────────────────────

function MoreDetail({ overview }: { overview: Overview }) {
  return (
    <OverviewPanels asCards={false}>
      <OverviewPanel
        value="charts"
        asCard={false}
        header={
          <>
            <span className="text-sm font-semibold text-nw-ink">Charts</span>
            <span className="ds-meta ml-auto mr-2 hidden truncate sm:inline">
              Asset allocation, cover, cashflow and figures by policy type
            </span>
          </>
        }
      >
        <div className="space-y-5 px-5 py-4">
          <KPISummaryTable kpis={overview.kpiValues} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <AssetAllocationChart data={overview.assetAllocationData} />
            <InsuranceCoverageChart items={overview.insuranceCoverageItems} />
          </div>
          <CashflowWaterfallChart data={overview.cashflowData} />
          <CategoryPolicyKPIs categories={overview.categoryKPIs} />
        </div>
      </OverviewPanel>
      <OverviewPanel
        value="reviews"
        asCard={false}
        header={
          <>
            <span className="text-sm font-semibold text-nw-ink">Needs analyses</span>
            <span className="ds-meta ml-auto mr-2 hidden truncate sm:inline">
              {overview.fnaPublished} published · {overview.fnaInProgress} in progress
              {overview.fnaOverdue > 0 ? ` · ${overview.fnaOverdue} overdue for review` : ''}
            </span>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 px-5 py-4 md:grid-cols-2 lg:grid-cols-3">
          {overview.fnaStatuses.map((fna) => (
            <FNAStatusCard key={fna.key} fna={fna} />
          ))}
        </div>
      </OverviewPanel>
    </OverviewPanels>
  );
}

/**
 * Below "The plan" on the adviser's client page.
 */
export function RecordOverviewLower({
  overview,
  clientId,
  onOpenPolicies,
}: {
  overview: Overview;
  clientId: string;
  onOpenPolicies?: () => void;
}) {
  return (
    <>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
        <PortfolioCard overview={overview} onOpen={onOpenPolicies} />
        <NetWorthCard overview={overview} clientId={clientId} />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 xl:items-start">
        <HealthCard overview={overview} />
        <FamilyCard overview={overview} />
        <DocumentsCard overview={overview} />
      </div>
      <ActivityCard overview={overview} />
      <MoreDetail overview={overview} />
    </>
  );
}
