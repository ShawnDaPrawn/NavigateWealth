/**
 * Your plan (five areas), the retirement outlook, and what is waiting for the
 * client, on Home (design: `Main`).
 */
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import { Meter, Pill } from '../ui/NwParts';
import {
  BTN_P,
  BTN_S,
  CARD,
  CARD_B,
  CARD_H,
  COUNT,
  H2,
  H3,
  META,
  ROWS,
  ROW,
  ROW_LINK,
  STRONG,
} from '../ui/nw';
import { StatusChip } from './HomeCards';
import { STATUS_FILL } from './homeStyles';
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
      <div className={CARD_H}>
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
          <h2 id="plan-title" className={H2}>
            Your plan
          </h2>
          <p className={`${META} max-w-3xl`}>{intro}</p>
        </div>
        {plan.state !== 'full' && (
          <button type="button" className={BTN_S} onClick={onAskReview}>
            Ask for a review
          </button>
        )}
      </div>
      <ul className={ROWS}>
        {plan.areas.map((area) => (
          <li key={area.id}>
            <Link to={area.href} className={`${ROW_LINK} flex-wrap`}>
              <span className="flex min-w-0 flex-[0_1_280px] flex-col">
                <span className={STRONG}>{area.title}</span>
                <span className={META}>{area.subtitle}</span>
              </span>
              <span className="inline-flex min-w-[96px] shrink-0">
                <StatusChip status={area.status} />
              </span>
              <span className="flex min-w-0 flex-[2_1_280px] flex-col gap-1.5">
                <span className="text-[13px] text-[#3d4556]">
                  <span className={STRONG}>{area.headline}</span>
                  {area.against && <> {area.against}</>}
                </span>
                {area.progress !== undefined && (
                  <Meter value={area.progress} fill={STATUS_FILL[area.status]} />
                )}
                {area.note && <span className={META}>{area.note}</span>}
              </span>
              <span className={`${META} whitespace-nowrap sm:flex-[0_0_96px] sm:text-right`}>
                {area.monthly > 0 ? `${formatCurrencyWhole(area.monthly)} pm` : ''}
              </span>
              <ChevronRight
                aria-hidden="true"
                className="hidden h-[18px] w-[18px] text-[#5e6676] sm:block"
              />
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
        <div className={CARD_H}>
          <h2 id="retirement-title" className={H3}>
            Retirement savings
          </h2>
          <StatusChip status="not-reviewed" />
        </div>
        <div className={`${CARD_B} flex flex-col gap-4`}>
          <dl className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1">
              <dt className={META}>Saved so far</dt>
              <dd className={`${STRONG} text-[17px] whitespace-nowrap`}>
                {formatCurrencyWhole(outlook.saved)}
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className={META}>Going in each month</dt>
              <dd className={`${STRONG} text-[17px] whitespace-nowrap`}>
                {formatCurrencyWhole(outlook.monthlyIn)}
              </dd>
            </div>
          </dl>
          <p className="text-[14px] text-[#3d4556]">
            What you will need when you stop working has not been worked out yet, so there is no
            target to measure this against.
          </p>
          <button type="button" className={BTN_S} onClick={onAskReview}>
            Ask for a retirement review
          </button>
        </div>
      </section>
    );
  }

  const projected = outlook.projected ?? 0;
  const required = outlook.required ?? 0;
  const share = required > 0 ? Math.min(100, Math.round((projected / required) * 100)) : 100;
  const extra = outlook.extraMonthly ?? 0;
  return (
    <section aria-labelledby="retirement-title" className={CARD}>
      <div className={CARD_H}>
        <h2 id="retirement-title" className={H3}>
          Retirement outlook
        </h2>
        <Pill tone={share >= 100 ? 'ok' : 'warn'}>{share}% of the way</Pill>
      </div>
      <div className={`${CARD_B} flex flex-col gap-4`}>
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-[13px] text-[#3d4556]">
              <span>On your current path</span>
              <span className={`${STRONG} whitespace-nowrap`}>
                {formatCurrencyWhole(projected)}
              </span>
            </div>
            <Meter value={share} tall label={`${share}% of what your plan needs`} />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-[13px] text-[#3d4556]">
              <span>What your plan needs</span>
              <span className={`${STRONG} whitespace-nowrap`}>{formatCurrencyWhole(required)}</span>
            </div>
            <Meter value={100} fill="stone" tall />
          </div>
        </div>
        {extra > 0 && (
          <p className="text-[14px] text-[#3d4556]">
            <span className={`${STRONG} whitespace-nowrap`}>
              {formatCurrencyWhole(extra)} more a month
            </span>{' '}
            closes the gap.
          </p>
        )}
      </div>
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
    <section aria-labelledby="waiting-title" className={`${CARD} lg:col-span-2`}>
      <div className={CARD_H}>
        <h2 id="waiting-title" className={`${H2} flex items-center gap-2`}>
          Waiting for you
        </h2>
        {items.length > 0 && <span className={COUNT}>{items.length}</span>}
      </div>
      {items.length === 0 ? (
        <p className={`${CARD_B} ${META}`}>Nothing is waiting for you.</p>
      ) : (
        <ul className={ROWS}>
          {items.map((item) => (
            <li key={item.id} className={`${ROW} flex-wrap`}>
              <Pill tone={item.kind === 'Sign' ? 'warn' : 'info'}>{item.kind}</Pill>
              <span className="flex min-w-0 flex-[1_1_260px] flex-col">
                <span className={STRONG}>{item.title}</span>
                {item.detail && <span className={META}>{item.detail}</span>}
              </span>
              <Link to={item.href} className={item.kind === 'Sign' ? BTN_P : BTN_S}>
                {item.action}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
