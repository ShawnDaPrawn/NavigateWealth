/**
 * The head of the adviser's client Overview: where the client stands, in one
 * card. Net worth leads, with its saved history as a line; the portfolio and
 * the premiums sit beside it; the financial health score closes the row, with
 * what it counts and the indicators, so the score is never a bare number.
 */
import { cn } from '../../../../../ui/utils';
import { DsButton } from '../../../../layout/page';
import { fmtDate, money } from '../clientOverview/format';
import {
  netWorthChange,
  sparkline,
  useNetWorthSnapshots,
} from '../clientOverview/netWorthSnapshots';
import {
  HEALTH_INDICATORS,
  type HealthReading,
  type HealthTone,
  healthReading,
} from '../clientOverview/healthScore';
import { overviewFigures } from '../clientOverview/recordSummary';
import type { ClientOverviewData } from '../clientOverview/useClientOverviewData';
import type { KPIStatus } from '../../constants';

const EYEBROW = 'text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-nw-muted';
const SERIF = 'font-[family-name:var(--nw-font-serif)] font-medium tabular-nums text-nw-ink';

const DOT: Record<KPIStatus, string> = {
  good: 'bg-[#15803d]',
  caution: 'bg-[#b45309]',
  gap: 'bg-[#b91c1c]',
  'no-data': 'border border-nw-line-strong bg-white',
};

const STATUS_WORD: Record<KPIStatus, string> = {
  good: 'healthy',
  caution: 'to review',
  gap: 'shortfall',
  'no-data': 'no data',
};

const RING: Record<HealthTone, string> = { ok: '#15803d', warn: '#b45309', bad: '#b91c1c' };

/** What the score counts, and what it takes to have one. */
const HEALTH_NOTE = {
  adviser: {
    scored: 'Out of 100: cover, needs analyses, retirement, net worth and the details on file',
    none: 'It takes an income, or a published risk or retirement analysis',
  },
  client: {
    scored: 'Out of 100: your cover, reviews, retirement, net worth and details',
    none: 'It takes your income, or a review with your adviser',
  },
};

function HealthRing({ score, reading }: { score: number | null; reading: HealthReading }) {
  const r = 32;
  const length = 2 * Math.PI * r;
  const filled = (Math.max(0, Math.min(100, score ?? 0)) / 100) * length;
  return (
    <div className="relative size-[84px] shrink-0">
      <svg viewBox="0 0 84 84" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="42" cy="42" r={r} fill="none" stroke="#efebe3" strokeWidth="7" />
        {reading.tone && (
          <circle
            cx="42"
            cy="42"
            r={r}
            fill="none"
            stroke={RING[reading.tone]}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={`${filled} ${length}`}
          />
        )}
      </svg>
      <span className={cn(SERIF, 'absolute inset-0 grid place-items-center text-[26px]')}>
        {reading.value}
      </span>
    </div>
  );
}

function NetWorthZone({ overview, clientId }: { overview: ClientOverviewData; clientId: string }) {
  const { snapshots, loading, save } = useNetWorthSnapshots(overview, clientId);
  const hasBalanceSheet = overview.totalAssets > 0 || overview.totalLiabilities > 0;
  const path = sparkline(snapshots, 320, 56);
  const change = hasBalanceSheet ? netWorthChange(snapshots, overview.netWorth) : null;
  const latest = snapshots
    .map((s) => s.date)
    .sort()
    .at(-1);
  return (
    <div className="flex min-w-0 flex-col p-5 sm:p-6">
      <p className={EYEBROW}>Net worth</p>
      <p
        className={cn(
          SERIF,
          'mt-1.5 whitespace-nowrap text-[36px] leading-[40px] tracking-[-0.02em] sm:text-[40px] sm:leading-[44px]',
        )}
      >
        {hasBalanceSheet ? money(overview.netWorth) : '—'}
      </p>
      {change && change.amount !== 0 && (
        <p
          className={cn(
            'mt-1.5 text-[13px] font-semibold tabular-nums',
            change.amount > 0 ? 'text-[#15803d]' : 'text-[#b91c1c]',
          )}
        >
          {change.amount > 0 ? '+' : '−'}
          {money(Math.abs(change.amount))} since {fmtDate(change.since)}
        </p>
      )}
      <p className="ds-meta mt-1">
        {hasBalanceSheet
          ? `${money(overview.totalAssets)} assets less ${money(overview.totalLiabilities)} debt`
          : 'No assets or debt recorded'}
      </p>
      <div className="mt-4 flex min-h-16 flex-1 flex-col justify-end">
        {path ? (
          <svg
            viewBox="0 0 320 56"
            preserveAspectRatio="none"
            className="min-h-16 w-full flex-1 overflow-visible"
            role="img"
            aria-label={`Net worth over ${snapshots.length} saved snapshots`}
          >
            <defs>
              <linearGradient id="nw-hero-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="#6d28d9" stopOpacity="0.14" />
                <stop offset="1" stopColor="#6d28d9" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={path.area} fill="url(#nw-hero-fill)" />
            <path
              d={path.line}
              fill="none"
              stroke="#6d28d9"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        ) : (
          <div className="flex h-16 items-end border-b border-dashed border-nw-line-strong pb-2">
            <span className="ds-meta">
              {loading
                ? 'Loading saved snapshots'
                : 'Save a snapshot now and then to draw the trend here.'}
            </span>
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="ds-meta">
          {latest
            ? `${snapshots.length} ${snapshots.length === 1 ? 'snapshot' : 'snapshots'}, last ${fmtDate(latest)}`
            : 'No snapshots saved'}
        </span>
        <DsButton
          size="sm"
          variant="ghost"
          className="-mr-2 print:hidden"
          disabled={save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending ? 'Saving' : 'Save snapshot'}
        </DsButton>
      </div>
      {save.isError && (
        <p className="ds-meta mt-1 text-[#b91c1c]">The snapshot was not saved. Try again.</p>
      )}
    </div>
  );
}

/**
 * The client's net worth: what they own against what they owe. The saved
 * snapshots are the adviser's (the endpoint is admin only), so the client's
 * card draws the split instead of a trend.
 */
function ClientNetWorthZone({ overview }: { overview: ClientOverviewData }) {
  const own = overview.totalAssets;
  const owe = overview.totalLiabilities;
  const total = own + owe;
  return (
    <div className="flex min-w-0 flex-col p-5 sm:p-6">
      <p className={EYEBROW}>Your net worth</p>
      <p
        className={cn(
          SERIF,
          'mt-1.5 whitespace-nowrap text-[36px] leading-[40px] tracking-[-0.02em] sm:text-[40px] sm:leading-[44px]',
        )}
      >
        {total > 0 ? money(overview.netWorth) : '—'}
      </p>
      <p className="ds-meta mt-1.5">
        {total > 0
          ? 'What you own less what you owe'
          : 'Nothing recorded yet. Your adviser adds what you own and owe at your review.'}
      </p>
      {total > 0 && (
        <div className="mt-6">
          <div
            className="flex h-2.5 gap-0.5 overflow-hidden rounded-full"
            role="img"
            aria-label={`You owe ${Math.round((owe / Math.max(own, 1)) * 100)}% of what you own`}
          >
            <span className="bg-nw-ink" style={{ width: `${(own / total) * 100}%` }} />
            <span className="bg-[#d3ccbf]" style={{ width: `${(owe / total) * 100}%` }} />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <dt className="ds-meta flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 rounded-full bg-nw-ink" />
                What you own
              </dt>
              <dd className="mt-0.5 whitespace-nowrap text-[15px] font-semibold tabular-nums text-nw-ink">
                {money(own)}
              </dd>
            </div>
            <div>
              <dt className="ds-meta flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 rounded-full bg-[#d3ccbf]" />
                What you owe
              </dt>
              <dd className="mt-0.5 whitespace-nowrap text-[15px] font-semibold tabular-nums text-nw-ink">
                {money(owe)}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}

function Figure({
  label,
  value,
  meta,
  className,
}: {
  label: string;
  value: string;
  meta: string;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col p-5 sm:p-6', className)}>
      <dt className={EYEBROW}>{label}</dt>
      <dd
        className={cn(SERIF, 'mt-1.5 whitespace-nowrap text-[28px] leading-8 tracking-[-0.015em]')}
      >
        {value}
      </dd>
      <dd className="ds-meta mt-1 whitespace-pre-line">{meta}</dd>
    </div>
  );
}

export function PositionHero({
  overview,
  clientId,
  audience = 'adviser',
}: {
  overview: ClientOverviewData;
  clientId: string;
  /** The client's Home words it for them and leaves out the adviser's snapshots. */
  audience?: 'adviser' | 'client';
}) {
  const client = audience === 'client';
  const [, portfolio, premiums, ratio] = overviewFigures({
    netWorth: overview.netWorth,
    totalAssets: overview.totalAssets,
    totalLiabilities: overview.totalLiabilities,
    portfolioValue: overview.retirementCurrentValue + overview.investmentCurrentValue,
    monthlyPremiums: overview.totalAllPremiums,
    policyCount: overview.allPolicies.length,
    grossMonthly: overview.grossMonthly,
    premiumToIncomeRatio: overview.premiumToIncomeRatio,
  });
  const split = [
    overview.retirementCurrentValue > 0 && `Retirement ${money(overview.retirementCurrentValue)}`,
    overview.investmentCurrentValue > 0 && `Investments ${money(overview.investmentCurrentValue)}`,
  ].filter(Boolean);
  const premiumsMeta =
    overview.grossMonthly > 0 && overview.allPolicies.length > 0
      ? `${premiums.meta}, ${ratio.value} of ${client ? 'your gross income' : 'gross income'}`
      : premiums.meta;
  const health = healthReading(overview.healthScore);
  return (
    <section
      className="ds-card overflow-hidden"
      aria-label={client ? 'Your financial position' : 'Financial position'}
    >
      <div className="grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
        {client ? (
          <ClientNetWorthZone overview={overview} />
        ) : (
          <NetWorthZone overview={overview} clientId={clientId} />
        )}
        <dl className="grid border-t border-nw-line-soft sm:grid-cols-2 lg:grid-cols-1 lg:border-l lg:border-t-0">
          <Figure
            label={client ? 'Invested and retirement' : 'Portfolio value'}
            value={client && split.length === 0 ? '—' : portfolio.value}
            meta={
              split.length > 0 ? split.join('\n') : client ? 'Nothing recorded yet' : portfolio.meta
            }
          />
          <Figure
            className="border-t border-nw-line-soft sm:border-l sm:border-t-0 lg:border-l-0 lg:border-t"
            label={client ? 'Premiums a month' : 'Monthly premiums'}
            value={client && overview.allPolicies.length === 0 ? '—' : premiums.value}
            meta={premiumsMeta}
          />
        </dl>
        <div className="flex min-w-0 flex-col border-t border-nw-line-soft p-5 sm:p-6 lg:border-l lg:border-t-0">
          <p className={EYEBROW}>{client ? 'Your financial health' : 'Financial health'}</p>
          <div className="mt-3 flex items-center gap-4">
            <HealthRing score={overview.healthScore} reading={health} />
            <div className="flex min-w-0 flex-col items-start gap-1.5">
              <span className={cn('ds-pill', health.tone)}>{health.label}</span>
              <span className="ds-meta">
                {HEALTH_NOTE[audience][health.tone ? 'scored' : 'none']}
              </span>
            </div>
          </div>
          <ul className="mt-4 flex flex-col" aria-label="Health indicators">
            {HEALTH_INDICATORS.map(({ id, label }) => {
              const kpi = overview.kpiValues.find((k) => k.id === id);
              const status: KPIStatus = kpi?.status ?? 'no-data';
              return (
                <li
                  key={id}
                  className="flex items-center gap-2.5 border-t border-nw-line-soft py-[7px] text-[13px] first:border-t-0"
                >
                  <span className={cn('size-2 shrink-0 rounded-full', DOT[status])} />
                  <span className="min-w-0 flex-1 text-nw-text">{label}</span>
                  <span className="sr-only">{STATUS_WORD[status]}</span>
                  <span
                    className={cn(
                      'whitespace-nowrap tabular-nums',
                      status === 'no-data' ? 'text-nw-muted' : 'font-semibold text-nw-ink',
                    )}
                  >
                    {status === 'no-data' || !kpi ? 'No data' : kpi.displayValue}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
