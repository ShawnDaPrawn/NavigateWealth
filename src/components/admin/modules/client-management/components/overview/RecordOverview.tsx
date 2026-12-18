/**
 * The Overview on the adviser's client record page.
 *
 *   ┌ Financial position: net worth and its trend · portfolio · premiums · health ┐
 *   ├ work column ─────────────────────────────┬ rail ─────────────┤
 *   │ Needs attention                         │ Client            │
 *   │ The plan                                │ Balance sheet     │
 *   │ Portfolio                               │ Family            │
 *   │ More detail (charts, needs analyses)    │ Documents         │
 *   │                                         │ Recent activity   │
 *   └─────────────────────────────────────────┴───────────────────┘
 *
 * The work column is what the adviser acts on; the rail is reference. Below
 * 1280px the rail drops under the work column in two columns, and on a phone
 * everything is one column.
 *
 * The client portal keeps its own overview (PillarCard, UnifiedActionItems);
 * these parts are only used inside the admin record page.
 */
import type { ActionItem } from '../clientOverview/actionItems';
import { planRows } from '../clientOverview/planRows';
import type { ClientOverviewData } from '../clientOverview/useClientOverviewData';
import type { ActionItemAction } from './ActionItems';
import { AttentionCard } from './AttentionCard';
import { CategoryPolicyKPIs } from './CategoryPolicyKPIs';
import { ClientRail } from './ClientRail';
import { FNAStatusCard } from './FNAStatusCard';
import { KPISummaryTable } from './KPISummaryTable';
import {
  AssetAllocationChart,
  CashflowWaterfallChart,
  InsuranceCoverageChart,
} from './OverviewCharts';
import { OverviewPanel, OverviewPanels } from './OverviewPanel';
import { PlanTable } from './PlanTable';
import { PortfolioCard } from './PortfolioCard';
import { PositionHero } from './PositionHero';

type Tab = 'personal' | 'policies' | 'documents' | 'compliance';

/** The charts and the needs analyses' own cards, one click away, closed. */
function MoreDetail({ overview }: { overview: ClientOverviewData }) {
  return (
    <section aria-label="More detail">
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
    </section>
  );
}

export function RecordOverview({
  overview,
  clientId,
  actionFor,
  onOpenTab,
}: {
  overview: ClientOverviewData;
  clientId: string;
  actionFor?: (item: ActionItem) => ActionItemAction | undefined;
  onOpenTab?: (tab: Tab) => void;
}) {
  const openPolicies = onOpenTab ? () => onOpenTab('policies') : undefined;
  return (
    <div className="flex flex-col gap-4">
      <PositionHero overview={overview} clientId={clientId} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <AttentionCard items={overview.actionItems} actionFor={actionFor} />
          <PlanTable
            rows={planRows({
              fnaResultsMap: overview.fnaResultsMap,
              fnaStatuses: overview.fnaStatuses,
              gapAnalysis: overview.gapAnalysis,
              policies: {
                risk: overview.policiesByCategory.risk ?? [],
                medical: overview.policiesByCategory.medical ?? [],
                estate: overview.policiesByCategory.estate ?? [],
              },
              retirementValue: overview.retirementCurrentValue,
              investmentValue: overview.investmentCurrentValue,
              hasTaxNumber: !!overview.p?.taxNumber?.trim(),
            })}
            onOpen={openPolicies}
          />
          <PortfolioCard overview={overview} onOpen={openPolicies} />
          <MoreDetail overview={overview} />
        </div>
        <ClientRail
          overview={overview}
          onOpenPersonal={onOpenTab ? () => onOpenTab('personal') : undefined}
        />
      </div>
    </div>
  );
}
