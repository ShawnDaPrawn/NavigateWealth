/**
 * CM-Overview parts for the adviser's client record page: the key figures,
 * the compact pillar tiles, "What needs doing" and "At a glance".
 *
 * The client portal keeps its own overview (PillarCard, UnifiedActionItems);
 * these are only used when the overview sits inside the admin record page.
 */

import { useState } from 'react';
import { HEALTH_SUB_SCORE_CONFIG } from '../../constants';
import type { HealthSubScores } from '../../utils';
import type { PillarData } from '../clientOverview/pillars';
import type { ActionItem } from '../clientOverview/actionItems';
import type { ActionItemAction } from './ActionItems';
import {
  glanceFacts,
  overviewFigures,
  type GlanceFact,
  type OverviewFigure,
} from '../clientOverview/recordSummary';
import type { ClientOverviewData } from '../clientOverview/useClientOverviewData';
import { DsButton } from '../../../../layout/page';
import { cn } from '../../../../../ui/utils';

const HEALTH_PILL: Record<PillarData['health'], { tone: string; label: string }> = {
  healthy: { tone: 'ok', label: 'Healthy' },
  attention: { tone: 'warn', label: 'Review' },
  critical: { tone: 'bad', label: 'Shortfall' },
  'no-data': { tone: '', label: 'No data' },
};

const FNA_LINE: Record<string, string> = {
  published: 'FNA published',
  draft: 'FNA draft',
  not_started: 'No FNA',
  error: 'FNA error',
  loading: 'FNA …',
};

/** Which health sub-score belongs to which pillar. */
const PILLAR_SCORE: Record<string, keyof typeof HEALTH_SUB_SCORE_CONFIG> = {
  'risk-planning': 'risk',
  'medical-aid': 'medicalAid',
  retirement: 'retirement',
  investment: 'investments',
  estate: 'estatePlanning',
};

const meterTone = (score: number) => (score >= 75 ? 'ok' : score >= 40 ? 'warn' : 'bad');

export function PillarTiles({
  pillars,
  subScores,
  onOpen,
}: {
  pillars: PillarData[];
  subScores: HealthSubScores;
  onOpen?: () => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {pillars.map((pillar) => {
        const pill = HEALTH_PILL[pillar.health];
        const key = PILLAR_SCORE[pillar.id];
        const hasData = key ? subScores.hasData[key] : false;
        const score = key ? subScores[key] : 0;
        const line = [
          `${pillar.policyCount} ${pillar.policyCount === 1 ? 'policy' : 'policies'}`,
          pillar.fnaStatus ? FNA_LINE[pillar.fnaStatus] : null,
        ]
          .filter(Boolean)
          .join(' · ');
        const Tag = onOpen ? 'button' : 'div';
        return (
          <Tag
            key={pillar.id}
            {...(onOpen ? { type: 'button' as const, onClick: onOpen } : {})}
            className={cn(
              'ds-card flex flex-col gap-2 p-3.5 text-left',
              onOpen && 'transition-colors hover:border-[#b9b2a4]',
            )}
          >
            <span className="flex items-center justify-between gap-2">
              <b className="text-[13.5px] font-semibold text-nw-ink">{pillar.title}</b>
              <span className={cn('ds-pill', pill.tone)}>{pill.label}</span>
            </span>
            <span
              className={cn('ds-meter', hasData && meterTone(score))}
              role="img"
              aria-label={hasData ? `${pillar.title} score ${score}%` : `${pillar.title}: no data`}
            >
              <i style={{ width: `${hasData ? Math.max(score, 2) : 0}%` }} />
            </span>
            <span className="ds-meta">{line}</span>
            <span className="ds-meta">
              {pillar.primaryValue} · {pillar.primaryLabel}
            </span>
          </Tag>
        );
      })}
    </div>
  );
}

const PRIORITY_PILL: Record<ActionItem['priority'], { tone: string; label: string }> = {
  urgent: { tone: 'bad', label: 'Act now' },
  attention: { tone: 'warn', label: 'Monitor' },
  recommended: { tone: '', label: 'Nice to have' },
};

const CATEGORY_LINE: Record<ActionItem['category'], string> = {
  fna: 'Financial review',
  coverage: 'Cover',
  renewal: 'Renewal',
  profile: 'Client info',
  compliance: 'Documents & compliance',
};

const COLLAPSED_COUNT = 6;

export function NeedsDoingCard({
  items,
  actionFor,
}: {
  items: ActionItem[];
  actionFor?: (item: ActionItem) => ActionItemAction | undefined;
}) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? items : items.slice(0, COLLAPSED_COUNT);
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-label="What needs doing">
      <div className="ds-card-h">
        <h2 className="ds-h2 !text-[15px]">What needs doing</h2>
        <span className="ds-meta">
          {items.length === 0
            ? 'Nothing outstanding'
            : `${items.length} ${items.length === 1 ? 'action' : 'actions'}`}
        </span>
      </div>
      {shown.map((item) => {
        const pill = PRIORITY_PILL[item.priority];
        const action = actionFor?.(item);
        return (
          <div key={item.id} className="ds-todo-row flex-wrap sm:flex-nowrap">
            <span className={cn('ds-pill w-[104px] shrink-0 justify-center', pill.tone)}>
              {pill.label}
            </span>
            <div className="min-w-0 grow basis-[240px]">
              <b className="block text-[13.5px] font-medium text-nw-ink">{item.title}</b>
              <span className="ds-meta">{item.detail || CATEGORY_LINE[item.category]}</span>
            </div>
            {action && (
              <DsButton size="sm" className="shrink-0 print:hidden" onClick={action.run}>
                {action.label}
              </DsButton>
            )}
          </div>
        );
      })}
      {items.length > COLLAPSED_COUNT && (
        <div className="border-t border-nw-line px-4 py-2.5 print:hidden">
          <DsButton size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show fewer' : `Show all ${items.length}`}
          </DsButton>
        </div>
      )}
    </section>
  );
}

/**
 * The five figures across the top. Cells are bordered on their left and top
 * and the grid is pulled up and left by a pixel, so only inner rules show
 * however many columns fit.
 */
export function OverviewFiguresStrip({ figures }: { figures: OverviewFigure[] }) {
  return (
    <section className="ds-card overflow-hidden" aria-label="Key figures">
      <dl className="-ml-px -mt-px grid grid-cols-1 min-[400px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        {figures.map((figure) => (
          <div
            key={figure.label}
            className="flex min-w-0 flex-col gap-1 border-l border-t border-nw-line-soft px-5 py-4"
          >
            <dt className="text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-nw-muted">
              {figure.label}
            </dt>
            <dd className="whitespace-nowrap text-[22px] leading-8 tracking-[-0.01em] text-nw-ink tabular-nums sm:text-[24px]">
              {figure.value}
            </dd>
            <dd className="ds-meta">
              {figure.tone ? (
                <span className={cn('ds-pill', figure.tone)}>{figure.meta}</span>
              ) : (
                figure.meta
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function AtAGlanceCard({
  facts,
  onOpenDetails,
}: {
  facts: GlanceFact[];
  onOpenDetails?: () => void;
}) {
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-label="At a glance">
      <div className="ds-card-h">
        <h2 className="ds-h2 !text-[15px]">At a glance</h2>
        {onOpenDetails && (
          <DsButton size="sm" variant="ghost" className="print:hidden" onClick={onOpenDetails}>
            Open personal details
          </DsButton>
        )}
      </div>
      <dl className="ds-card-b grid grid-cols-2 gap-x-4 gap-y-4">
        {facts.map((fact) => (
          <div key={fact.label} className="flex min-w-0 flex-col">
            <dt className="ds-lbl">{fact.label}</dt>
            <dd className="break-words text-[13.5px] font-medium text-nw-ink">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * The top of the Overview on the adviser's client page: the key figures, the
 * pillar tiles, then "What needs doing" beside "At a glance".
 */
export function RecordOverviewTop({
  overview,
  actionFor,
  onOpenTab,
}: {
  overview: ClientOverviewData;
  actionFor?: (item: ActionItem) => ActionItemAction | undefined;
  onOpenTab?: (tab: 'personal' | 'policies') => void;
}) {
  const figures = overviewFigures({
    netWorth: overview.netWorth,
    totalAssets: overview.totalAssets,
    totalLiabilities: overview.totalLiabilities,
    portfolioValue: overview.retirementCurrentValue + overview.investmentCurrentValue,
    monthlyPremiums: overview.totalAllPremiums,
    policyCount: overview.allPolicies.length,
    grossMonthly: overview.grossMonthly,
    premiumToIncomeRatio: overview.premiumToIncomeRatio,
    healthScore: overview.healthScore,
    healthLabel: overview.healthLabel,
  });
  return (
    <>
      <OverviewFiguresStrip figures={figures} />
      <PillarTiles
        pillars={overview.pillars}
        subScores={overview.subScores}
        onOpen={onOpenTab ? () => onOpenTab('policies') : undefined}
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
        <NeedsDoingCard items={overview.actionItems} actionFor={actionFor} />
        <AtAGlanceCard
          facts={glanceFacts(overview.p, overview.age)}
          onOpenDetails={onOpenTab ? () => onOpenTab('personal') : undefined}
        />
      </div>
    </>
  );
}
