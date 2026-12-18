/**
 * The smaller cards on the client's Home (design: `Main`): money, plan
 * review, Ask Vasco, the adviser, the budget and the latest documents.
 */
import { Link } from 'react-router';
import { Compass, FileText } from 'lucide-react';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import type { BudgetSplit } from '@/shared/budget/budgetSplit';
import { Meter, Pill } from '../ui/NwParts';
import {
  BTN_P,
  BTN_S,
  CARD,
  CARD_B,
  CARD_H,
  H3,
  LBL,
  LINK,
  META,
  PILL,
  ROWS,
  ROW_LINK,
  STRONG,
} from '../ui/nw';
import { PLAN_STATUS_LABEL, formatDay, type HomePlan, type PlanAreaStatus } from './homePlan';
import { STATUS_TONE } from './homeStyles';

export function StatusChip({ status }: { status: PlanAreaStatus }) {
  return <Pill tone={STATUS_TONE[status]}>{PLAN_STATUS_LABEL[status]}</Pill>;
}

// ── Money ────────────────────────────────────────────────────────────────

export interface MoneyFacts {
  netWorth: number;
  own: number;
  owe: number;
  invested: number;
  premiums: number;
}

export function MoneyCard({ money }: { money: MoneyFacts }) {
  const figures: Array<[string, number]> = [
    ['What you own', money.own],
    ['What you owe', money.owe],
    ['Invested and retirement', money.invested],
    ['Premiums a month', money.premiums],
  ];
  return (
    <section
      aria-label="Your money"
      className="flex min-w-0 flex-col justify-between gap-4 rounded-lg bg-[#0d1626] p-5 sm:gap-6 sm:p-7 lg:col-span-2"
    >
      <div className="flex flex-col gap-1.5 sm:gap-2">
        <p className={`${LBL} text-[#c5cad3]`}>Your net worth</p>
        <p className="font-[family-name:var(--nw-font-serif)] text-[40px] leading-[44px] font-medium tracking-[-0.02em] whitespace-nowrap text-white tabular-nums sm:text-[52px] sm:leading-[56px]">
          {formatCurrencyWhole(money.netWorth)}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-4 border-t border-[#2f3747] pt-4 sm:grid-cols-4 sm:gap-5 sm:pt-5">
        {figures.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col gap-1">
            <dt className={`${LBL} text-[#9aa3b2]`}>{label}</dt>
            <dd className="text-[17px] leading-6 whitespace-nowrap text-white tabular-nums sm:text-[20px] sm:leading-[26px]">
              {formatCurrencyWhole(value)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ── Plan review ──────────────────────────────────────────────────────────

export function PlanProgressCard({ plan, adviserName }: { plan: HomePlan; adviserName?: string }) {
  return (
    <section aria-labelledby="plan-progress-title" className={`${CARD} flex flex-col`}>
      <div className={CARD_H}>
        <h2 id="plan-progress-title" className={H3}>
          Plan review
        </h2>
        <Pill tone={plan.state === 'full' ? 'ok' : plan.state === 'none' ? 'plain' : 'info'}>
          {plan.state === 'full' ? 'Complete' : plan.state === 'none' ? 'Not started' : 'Under way'}
        </Pill>
      </div>
      <div className={`${CARD_B} flex flex-col gap-3.5`}>
        <p className="flex items-baseline gap-2">
          <span className="font-[family-name:var(--nw-font-serif)] text-[44px] leading-[48px] font-medium text-[#0d1626]">
            {plan.reviewedCount}
          </span>
          <span className={META}>
            of {plan.areas.length} areas reviewed
            {plan.state !== 'none' && plan.lastReviewedAt
              ? `, last on ${formatDay(plan.lastReviewedAt)}`
              : ''}
          </span>
        </p>
        {plan.state === 'none' && (
          <p className={META}>
            {adviserName || 'Your adviser'} reviews each area with you in a needs analysis.
          </p>
        )}
        <ul className="flex flex-col gap-2.5">
          {plan.areas.map((area) => (
            <li
              key={area.id}
              className="flex items-center justify-between gap-3 text-[13px] text-[#3d4556]"
            >
              <span>{area.title}</span>
              <StatusChip status={area.status} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// ── Ask Vasco ────────────────────────────────────────────────────────────

export function AskVascoCard({ questions }: { questions: string[] }) {
  return (
    <section
      aria-labelledby="ask-vasco-title"
      className={`${CARD} flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3`}
    >
      <Compass aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-[#6d28d9]" />
      <h2 id="ask-vasco-title" className="flex-[1_1_200px] text-[14px] text-[#5e6676]">
        Ask Vasco about your plan
      </h2>
      <ul className="flex flex-wrap gap-2">
        {questions.map((question) => (
          <li key={question}>
            <Link
              to={`/ai-advisor?ask=${encodeURIComponent(question)}`}
              className={`${PILL.plain} min-h-[44px] px-3 hover:border-[#8c8577] hover:text-[#0d1626]`}
            >
              {question}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Adviser ──────────────────────────────────────────────────────────────

export function AdviserCard({
  name,
  assigned,
  lastReviewedAt,
  onBook,
}: {
  name: string;
  assigned: boolean;
  lastReviewedAt?: string;
  onBook: () => void;
}) {
  const shown = assigned ? name : 'The Navigate Wealth team';
  const initials = shown
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <section aria-labelledby="adviser-title" className={CARD}>
      <div className={CARD_H}>
        <h2 id="adviser-title" className={H3}>
          Your adviser
        </h2>
      </div>
      <div className={`${CARD_B} flex flex-col gap-4`}>
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-[#efebe3] text-[15px] font-semibold text-[#2f3747]"
          >
            {initials}
          </span>
          <div className="flex min-w-0 flex-col">
            <span className={STRONG}>{shown}</span>
            <span className={META}>
              {lastReviewedAt
                ? `Last review ${formatDay(lastReviewedAt)}`
                : 'No review meeting yet'}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/communication" className={`${BTN_S} flex-[1_1_120px]`}>
            Message
          </Link>
          <button type="button" className={`${BTN_P} flex-[1_1_120px]`} onClick={onBook}>
            Book a meeting
          </button>
        </div>
      </div>
    </section>
  );
}

// ── Budget ───────────────────────────────────────────────────────────────

export function BudgetCard({ split }: { split: BudgetSplit }) {
  const started = split.takeHome > 0 && split.total > 0;
  return (
    <section aria-labelledby="budget-title" className={CARD}>
      <div className={CARD_H}>
        <h2 id="budget-title" className={H3}>
          Your budget each month
        </h2>
        <Link to="/profile?tab=budgeting" className={LINK}>
          Open budget
        </Link>
      </div>
      <div className={`${CARD_B} flex flex-col gap-3.5`}>
        {!started ? (
          <p className={META}>
            {split.takeHome > 0
              ? 'Add what you spend each month to see it against the 50/30/20 guide.'
              : 'Add your take-home pay and what you spend to see your budget against the 50/30/20 guide.'}
          </p>
        ) : (
          split.groups.map((group) => {
            const share = group.share ?? 0;
            const over = share > group.guide;
            const fill = group.key === 'savings' ? (over ? 'ok' : 'warn') : over ? 'warn' : 'ok';
            return (
              <div key={group.key} className="flex flex-col gap-1">
                <div className="flex justify-between text-[13px] text-[#3d4556]">
                  <span>{group.label}</span>
                  <span>
                    <span className={STRONG}>{share}%</span> of {group.guide}%
                  </span>
                </div>
                <Meter value={(share / group.guide) * 100} fill={fill} />
              </div>
            );
          })
        )}
        {split.takeHome > 0 && (
          <p className={META}>
            Take-home pay of{' '}
            <span className="whitespace-nowrap">{formatCurrencyWhole(split.takeHome)}</span>
            {split.total > 0 && (
              <>
                ;{' '}
                {split.left >= 0
                  ? `${formatCurrencyWhole(split.left)} not yet given a place`
                  : `${formatCurrencyWhole(-split.left)} more going out than coming in`}
              </>
            )}
            .
          </p>
        )}
      </div>
    </section>
  );
}

// ── Documents ────────────────────────────────────────────────────────────

export interface HomeDocument {
  id: string;
  title: string;
  date: string | null;
}

export function LatestDocumentsCard({ documents }: { documents: HomeDocument[] }) {
  return (
    <section aria-labelledby="documents-title" className={CARD}>
      <div className={CARD_H}>
        <h2 id="documents-title" className={H3}>
          Latest documents
        </h2>
        <Link to="/transactions-documents" className={LINK}>
          All documents
        </Link>
      </div>
      {documents.length === 0 ? (
        <p className={`${CARD_B} ${META}`}>No documents on your file yet.</p>
      ) : (
        <ul className={ROWS}>
          {documents.map((doc) => (
            <li key={doc.id}>
              <Link to="/transactions-documents" className={ROW_LINK}>
                <FileText
                  aria-hidden="true"
                  className="h-[18px] w-[18px] shrink-0 text-[#5e6676]"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`${STRONG} truncate`}>{doc.title}</span>
                  <span className={META}>{formatDay(doc.date)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
