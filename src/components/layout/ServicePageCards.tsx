/**
 * The cards of an area page (Risk management, Medical aid, ...), in the parts
 * of the client's Home and Policies pages:
 *
 *   - the figures across the area's policies;
 *   - one card per group of policies, each policy a single row that opens it;
 *   - for the rail, the area against the client's plan and what is worth a
 *     look.
 *
 * Guidelines refs: §8.7 (portal parts), §8.8 (44px to tap)
 */
import { ChevronRight } from 'lucide-react';
import { PlanMeasuredRow, type PlanRow } from '../admin/modules/client-management';
import { HeroFigure } from '../pages/productsServices/PoliciesHero';
import { PLAN_STATUS_LABEL, type PlanArea, type PlanAreaStatus } from '../portal/home/homePlan';
import { cn } from '../ui/utils';
import {
  policyRowView,
  sectionMeta,
  type AreaSection,
  type Figure,
  type PolicyRecord,
} from './servicePageView';
import type { ServicePageInsight } from './ServicePageLayout';

export function AreaFiguresCard({ title, figures }: { title: string; figures: Figure[] }) {
  return (
    <section
      aria-label={`Across your ${title.toLowerCase()} policies`}
      className="ds-card overflow-hidden"
    >
      <dl
        className={cn(
          'grid grid-cols-2 [&>div+div]:border-nw-line-soft max-lg:[&>div:nth-child(n+3)]:border-t max-lg:[&>div:nth-child(even)]:border-l lg:[&>div+div]:border-l',
          figures.length >= 4 ? 'lg:grid-cols-4' : figures.length === 3 ? 'lg:grid-cols-3' : '',
        )}
      >
        {figures.map((f) => (
          <HeroFigure key={f.label} label={f.label} value={f.value} meta={f.meta ?? ''} />
        ))}
      </dl>
    </section>
  );
}

function PolicyRow({
  policy,
  section,
  index,
  onOpen,
}: {
  policy: PolicyRecord;
  section: AreaSection;
  index: number;
  onOpen: (policy: PolicyRecord) => void;
}) {
  const row = policyRowView(policy, section.schema, index);
  return (
    <li className="border-t border-nw-line-soft first:border-t-0">
      <button
        type="button"
        onClick={() => onOpen(policy)}
        aria-label={`Open ${row.name}${row.detail ? `, ${row.detail}` : ''}`}
        className="flex min-h-[44px] w-full flex-col gap-2 px-5 py-3.5 text-left hover:bg-nw-paper-3 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-nw-violet md:flex-row md:items-center md:gap-4"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[14px] font-semibold text-nw-ink">{row.name}</span>
          {row.detail && <span className="ds-meta">{row.detail}</span>}
        </span>
        {row.figures.length > 0 && (
          <span className="grid grid-cols-2 gap-4 md:flex md:gap-8">
            {row.figures.map((f) => (
              <span key={f.label} className="flex min-w-0 flex-col md:w-[140px] md:items-end">
                <span className="text-[12px] leading-4 text-nw-muted">{f.label}</span>
                <span className="text-[14px] font-medium tabular-nums text-nw-ink">{f.value}</span>
              </span>
            ))}
          </span>
        )}
        <ChevronRight
          aria-hidden="true"
          className="hidden size-4 shrink-0 text-nw-muted md:block"
        />
      </button>
    </li>
  );
}

export function AreaSectionCard({
  section,
  onOpen,
}: {
  section: AreaSection;
  onOpen: (policy: PolicyRecord) => void;
}) {
  const headingId = `area-${section.id}`;
  const empty = section.policies.length === 0;
  return (
    <section aria-labelledby={headingId} className="ds-card min-w-0 overflow-hidden">
      <div className="ds-card-h">
        <div className="min-w-0">
          <h2 id={headingId} className="ds-h2">
            {section.title}
          </h2>
          <p className="ds-meta">
            {section.subtitle && !empty ? section.subtitle : sectionMeta(section)}
          </p>
        </div>
      </div>
      {empty ? (
        <p className="px-5 py-4 text-[14px] leading-[21px] text-nw-muted">
          {section.emptyMessage || 'Nothing held through us yet.'}
        </p>
      ) : (
        <ul aria-label={`${section.title} policies`}>
          {section.policies.map((policy, i) => (
            <PolicyRow
              key={String(policy.id ?? i)}
              policy={policy}
              section={section}
              index={i}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** The area's rows of the client's plan, measured by a published analysis, for the main column. */
export function AreaPlanCard({ measured }: { measured: PlanRow[] }) {
  return (
    <section aria-labelledby="area-plan" className="ds-card min-w-0 overflow-hidden">
      <div className="ds-card-h">
        <div className="min-w-0">
          <h2 id="area-plan" className="ds-h2">
            Against your plan
          </h2>
          <p className="ds-meta">From your published needs analysis</p>
        </div>
      </div>
      <ul aria-label="Against your plan">
        {measured.map((row) => (
          <PlanMeasuredRow key={row.need} row={row} />
        ))}
      </ul>
    </section>
  );
}

const VERDICT_TONE: Record<PlanAreaStatus, string> = {
  'on-track': 'ok',
  review: 'warn',
  shortfall: 'bad',
  'not-reviewed': 'info',
};

/**
 * Where the area stands in the client's plan when no row of it is measured,
 * for the rail: not reviewed yet, reviewed (as Home words it), or outside the
 * plan's five areas.
 */
export function AreaPlanStatusCard({
  area,
  onReview,
}: {
  /** The plan's area; absent for an area outside the plan's five. */
  area?: PlanArea;
  onReview?: () => void;
}) {
  const reviewed = !!area && area.status !== 'not-reviewed';
  return (
    <section aria-labelledby="area-plan" className="ds-card min-w-0 overflow-hidden">
      <div className="ds-card-h">
        <div className="min-w-0">
          <h2 id="area-plan" className="ds-h2">
            Your plan
          </h2>
          <p className="ds-meta">
            {!area ? 'At your review' : reviewed ? 'Reviewed' : 'Not reviewed yet'}
          </p>
        </div>
        {reviewed && (
          <span className={cn('ds-pill', VERDICT_TONE[area.status])}>
            {PLAN_STATUS_LABEL[area.status]}
          </span>
        )}
      </div>
      <div className="flex flex-col items-start gap-2 px-5 py-4">
        {reviewed ? (
          <p className="text-[14px] leading-[21px] text-nw-text">
            <span className="font-semibold text-nw-ink">{area.headline}</span>
            {area.against && <span className="block text-nw-muted">{area.against}</span>}
          </p>
        ) : (
          <p className="text-[14px] leading-[21px] text-nw-text">
            {area
              ? 'Once your adviser publishes your needs analysis, this shows what you hold against what you need.'
              : 'Your adviser looks at this area with you at your review.'}
          </p>
        )}
        {area && !reviewed && onReview && (
          <button
            type="button"
            onClick={onReview}
            className="-ml-2 inline-flex min-h-[44px] items-center rounded-md px-2 text-[13px] font-semibold text-nw-violet hover:bg-nw-violet-tint"
          >
            Go to your needs analysis
          </button>
        )}
      </div>
    </section>
  );
}

const SEVERITY: Record<ServicePageInsight['severity'], { tone: string; label: string }> = {
  high: { tone: 'bad', label: 'Important' },
  medium: { tone: 'warn', label: 'Soon' },
  low: { tone: 'info', label: 'Note' },
};

/** What is worth a look in this area, most pressing first. */
export function WorthALookCard({ insights }: { insights: ServicePageInsight[] }) {
  const order = { high: 0, medium: 1, low: 2 } as const;
  const sorted = [...insights].sort((a, b) => order[a.severity] - order[b.severity]);
  return (
    <section aria-labelledby="area-worth-a-look" className="ds-card min-w-0 overflow-hidden">
      <div className="ds-card-h">
        <div className="min-w-0">
          <h2 id="area-worth-a-look" className="ds-h2">
            Worth a look
          </h2>
          <p className="ds-meta">
            {sorted.length === 0 ? 'Nothing needs you here' : `${sorted.length} to look at`}
          </p>
        </div>
      </div>
      {sorted.length > 0 && (
        <ul aria-label="Worth a look">
          {sorted.map((insight) => {
            const sev = SEVERITY[insight.severity];
            const body = (
              <>
                <span className="flex items-start justify-between gap-3">
                  <span className="text-[14px] font-semibold leading-5 text-nw-ink">
                    {insight.title}
                  </span>
                  <span className={cn('ds-pill shrink-0', sev.tone)}>{sev.label}</span>
                </span>
                <span className="text-[13px] leading-[19px] text-nw-text">
                  {insight.description}
                </span>
              </>
            );
            return (
              <li key={insight.id} className="border-t border-nw-line-soft first:border-t-0">
                {insight.onClick ? (
                  <button
                    type="button"
                    onClick={insight.onClick}
                    className="flex min-h-[44px] w-full flex-col gap-1 px-5 py-3.5 text-left hover:bg-nw-paper-3"
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex flex-col gap-1 px-5 py-3.5">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
