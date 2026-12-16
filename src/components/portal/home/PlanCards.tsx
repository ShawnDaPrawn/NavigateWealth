/**
 * Your plan (five areas), the retirement outlook, and what is waiting for the
 * client, on Home.
 */
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import { Button } from '../../ui/button';
import { StatusChip } from './HomeCards';
import { CARD, CARD_TITLE } from './homeStyles';
import { formatDay, type HomePlan, type RetirementOutlook } from './homePlan';

// ── Your plan ────────────────────────────────────────────────────────────

export function PlanAreasCard({
  plan,
  adviserName,
  onAskReview,
}: {
  plan: HomePlan;
  adviserName?: string;
  onAskReview: () => void;
}) {
  const who = adviserName || 'your adviser';
  const intro =
    plan.state === 'none'
      ? `These are the facts of what you hold. Whether it is enough is what a needs analysis works out, and ${who} has not done one with you yet.`
      : plan.state === 'partial'
        ? `Reviewed areas are measured against the needs analyses ${who} published. The others show what you hold, not yet measured against what you need.`
        : `Measured against the needs analyses ${who} published${
            plan.lastReviewedAt ? `, the latest on ${formatDay(plan.lastReviewedAt)}` : ''
          }.`;

  return (
    <section aria-labelledby="plan-title" className={`${CARD} lg:col-span-3`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 id="plan-title" className={CARD_TITLE}>
            Your plan
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-gray-600">{intro}</p>
        </div>
        {plan.state !== 'full' && (
          <Button variant="outline" className="min-h-[44px] self-start" onClick={onAskReview}>
            Ask for a review
          </Button>
        )}
      </div>
      <ul className="mt-4 divide-y divide-gray-100">
        {plan.areas.map((area) => (
          <li key={area.id}>
            <Link
              to={area.href}
              className="grid min-h-[44px] grid-cols-1 gap-x-6 gap-y-1 py-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-center hover:bg-gray-50 -mx-2 px-2 rounded"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-gray-900">{area.title}</span>
                  <StatusChip status={area.status} />
                </div>
                <p className="text-xs text-gray-500">{area.subtitle}</p>
              </div>
              <div className="min-w-0 text-sm">
                <p className="text-gray-900">
                  {area.headline}
                  {area.against && <span className="text-gray-600"> {area.against}</span>}
                </p>
                {area.note && <p className="text-xs text-gray-500">{area.note}</p>}
              </div>
              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <span className="text-sm text-gray-700 tabular-nums">
                  {area.monthly > 0 ? `${formatCurrencyWhole(area.monthly)} pm` : ''}
                </span>
                <ChevronRight className="h-4 w-4 text-gray-400" aria-hidden />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Retirement ───────────────────────────────────────────────────────────

export function RetirementCard({
  outlook,
  onAskReview,
}: {
  outlook: RetirementOutlook;
  onAskReview: () => void;
}) {
  if (!outlook.reviewed) {
    return (
      <section aria-labelledby="retirement-title" className={CARD}>
        <div className="flex items-center justify-between gap-3">
          <h2 id="retirement-title" className={CARD_TITLE}>
            Retirement savings
          </h2>
          <StatusChip status="not-reviewed" />
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-4">
          <div>
            <dt className="text-xs text-gray-500">Saved so far</dt>
            <dd className="text-lg font-semibold text-gray-900 tabular-nums">
              {formatCurrencyWhole(outlook.saved)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">Going in each month</dt>
            <dd className="text-lg font-semibold text-gray-900 tabular-nums">
              {formatCurrencyWhole(outlook.monthlyIn)}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-gray-600">
          What you will need when you stop working has not been worked out yet, so there is no
          target to measure this against.
        </p>
        <Button variant="outline" className="mt-4 min-h-[44px]" onClick={onAskReview}>
          Ask for a retirement review
        </Button>
      </section>
    );
  }

  const projected = outlook.projected ?? 0;
  const required = outlook.required ?? 0;
  const share = required > 0 ? Math.min(100, Math.round((projected / required) * 100)) : 100;
  return (
    <section aria-labelledby="retirement-title" className={CARD}>
      <h2 id="retirement-title" className={CARD_TITLE}>
        Retirement outlook
      </h2>
      <dl className="mt-4 grid grid-cols-2 gap-4">
        <div>
          <dt className="text-xs text-gray-500">On your current path</dt>
          <dd className="text-lg font-semibold text-gray-900 tabular-nums">
            {formatCurrencyWhole(projected)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-gray-500">What your plan needs</dt>
          <dd className="text-lg font-semibold text-gray-900 tabular-nums">
            {formatCurrencyWhole(required)}
          </dd>
        </div>
      </dl>
      <div
        className="mt-4 h-2 rounded bg-gray-100"
        role="img"
        aria-label={`${share}% of what your plan needs`}
      >
        <div className="h-2 rounded bg-[#0D1626]" style={{ width: `${share}%` }} />
      </div>
      {(outlook.extraMonthly ?? 0) > 0 && (
        <p className="mt-3 text-sm text-gray-700">
          {formatCurrencyWhole(outlook.extraMonthly ?? 0)} more a month closes the gap.
        </p>
      )}
    </section>
  );
}

// ── Waiting for you ──────────────────────────────────────────────────────

export interface WaitingItem {
  id: string;
  kind: 'Sign' | 'In progress';
  title: string;
  detail?: string;
  action: string;
  href: string;
}

export function WaitingCard({ items }: { items: WaitingItem[] }) {
  return (
    <section aria-labelledby="waiting-title" className={CARD}>
      <h2 id="waiting-title" className={`${CARD_TITLE} flex items-center gap-2`}>
        Waiting for you
        {items.length > 0 && (
          <span className="rounded bg-gray-900 px-1.5 text-xs font-semibold text-white">
            {items.length}
          </span>
        )}
      </h2>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-gray-600">Nothing is waiting for you.</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
                  {item.kind}
                </p>
                <p className="text-sm font-medium text-gray-900">{item.title}</p>
                {item.detail && <p className="text-xs text-gray-500">{item.detail}</p>}
              </div>
              <Button asChild variant="outline" className="min-h-[44px] self-start sm:self-center">
                <Link to={item.href}>{item.action}</Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
