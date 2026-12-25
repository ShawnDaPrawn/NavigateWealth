/**
 * The figures across the client's policies, at the top of Policies, drawn as
 * the figures on their Home: what they pay a month, their own life cover
 * (against the recommendation where an analysis is published), and what they
 * have saved for retirement and invested.
 */
import { targetProgress } from '@/utils/targetProgress';
import type { PlanRow } from '../../admin/modules/client-management';
import { cn } from '../../ui/utils';
import { rand } from '../../portal/ui/money';
import { countText, type PoliciesView } from './policiesView';

const EYEBROW = 'text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-nw-muted';
const SERIF = 'font-[family-name:var(--nw-font-serif)] font-medium tabular-nums text-nw-ink';
const TONE: Record<string, string> = { healthy: 'ok', review: 'warn', shortfall: 'bad' };

/** One figure of a hero card: a label, a serif amount and a line under it. */
export function HeroFigure({
  label,
  value,
  meta,
  children,
}: {
  label: string;
  value: string;
  meta: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col p-5 sm:p-6">
      <dt className={EYEBROW}>{label}</dt>
      <dd
        className={cn(
          SERIF,
          'mt-1.5 whitespace-nowrap text-[26px] leading-[32px] sm:text-[30px] sm:leading-[36px]',
        )}
      >
        {value}
      </dd>
      <dd className="ds-meta mt-1">{meta}</dd>
      {children}
    </div>
  );
}

export function PoliciesHero({
  totals,
  lifeCover,
  life,
}: {
  totals: PoliciesView['totals'];
  /** The client's own life cover, as Home counts it; null while loading. */
  lifeCover: number | null;
  /** The life cover row of their plan, when an analysis has measured it. */
  life?: PlanRow;
}) {
  // The meter measures the cover shown above it against the need, not the
  // cover the analysis saved when it was published.
  const need = life ? Number(life.recommended.replace(/[^\d]/g, '')) : 0;
  const ratio = lifeCover !== null && need > 0 ? lifeCover / need : null;
  return (
    <section aria-label="Across your policies" className="ds-card overflow-hidden">
      <dl className="grid grid-cols-2 lg:grid-cols-4 [&>div+div]:border-nw-line-soft max-lg:[&>div:nth-child(n+3)]:border-t lg:[&>div+div]:border-l max-lg:[&>div:nth-child(even)]:border-l">
        <HeroFigure
          label="Premiums a month"
          value={rand(totals.premiums)}
          meta={`Across ${countText(totals.count, 'policy', 'policies')}`}
        />
        <HeroFigure
          label="Life cover"
          value={lifeCover === null ? '—' : rand(lifeCover)}
          meta={life ? `of ${life.recommended} needed` : 'Your own life cover'}
        >
          {ratio !== null && life && (
            <span
              className={cn('ds-meter mt-2.5 block !h-1.5', TONE[life.status])}
              role="img"
              aria-label={`${targetProgress(ratio * 100)}% of the life cover you need`}
            >
              <i style={{ width: `${Math.min(Math.max(ratio * 100, 2), 100)}%` }} />
            </span>
          )}
        </HeroFigure>
        <HeroFigure
          label="Retirement savings"
          value={totals.retirement.count > 0 ? rand(totals.retirement.value) : '—'}
          meta={
            totals.retirement.count > 0
              ? `Across ${countText(totals.retirement.count, 'fund', 'funds')}`
              : 'None held through us'
          }
        />
        <HeroFigure
          label="Investments"
          value={totals.investments.count > 0 ? rand(totals.investments.value) : '—'}
          meta={
            totals.investments.count > 0
              ? `Across ${countText(totals.investments.count, 'investment', 'investments')}`
              : 'None held through us'
          }
        />
      </dl>
    </section>
  );
}
