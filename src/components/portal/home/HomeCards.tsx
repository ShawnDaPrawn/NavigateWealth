/**
 * The smaller cards on the client's Home: money, plan progress, Ask Vasco,
 * the adviser and the latest documents.
 */
import { Link } from 'react-router';
import { ArrowRight, Bot, FileText } from 'lucide-react';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import { Button } from '../../ui/button';
import { PLAN_STATUS_LABEL, formatDay, type HomePlan, type PlanAreaStatus } from './homePlan';
import { CARD, CARD_TITLE, STATUS_CHIP } from './homeStyles';

export function StatusChip({ status }: { status: PlanAreaStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATUS_CHIP[status]}`}
    >
      {PLAN_STATUS_LABEL[status]}
    </span>
  );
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
      className="rounded-lg bg-[#0D1626] p-6 sm:p-7 text-white min-w-0 lg:col-span-2"
    >
      <p className="text-sm text-white/70">Your net worth</p>
      <p className="mt-1 text-3xl sm:text-4xl font-semibold tracking-tight tabular-nums">
        {formatCurrencyWhole(money.netWorth)}
      </p>
      <dl className="mt-6 grid grid-cols-2 gap-x-5 gap-y-4 border-t border-white/15 pt-5 sm:grid-cols-4">
        {figures.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-white/70">{label}</dt>
            <dd className="mt-1 text-base font-semibold tabular-nums">
              {formatCurrencyWhole(value)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ── Plan progress ────────────────────────────────────────────────────────

export function PlanProgressCard({ plan, adviserName }: { plan: HomePlan; adviserName?: string }) {
  return (
    <section aria-labelledby="plan-progress-title" className={CARD}>
      <h2 id="plan-progress-title" className={CARD_TITLE}>
        Plan review
      </h2>
      <p className="mt-3 text-2xl font-semibold text-gray-900">
        {plan.reviewedCount} of {plan.areas.length}
        <span className="ml-2 text-sm font-normal text-gray-600">areas reviewed</span>
      </p>
      <p className="mt-1 text-sm text-gray-600">
        {plan.state === 'none'
          ? `${adviserName || 'Your adviser'} reviews each area with you in a needs analysis.`
          : plan.lastReviewedAt
            ? `Last review ${formatDay(plan.lastReviewedAt)}`
            : null}
      </p>
      <ul className="mt-4 space-y-2">
        {plan.areas.map((area) => (
          <li key={area.id} className="flex items-center justify-between gap-3 text-sm">
            <span className="text-gray-800">{area.title}</span>
            <StatusChip status={area.status} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Ask Vasco ────────────────────────────────────────────────────────────

export function AskVascoCard({ questions }: { questions: string[] }) {
  return (
    <section aria-labelledby="ask-vasco-title" className={CARD}>
      <h2 id="ask-vasco-title" className={`${CARD_TITLE} flex items-center gap-2`}>
        <Bot className="h-4 w-4 text-gray-500" aria-hidden />
        Ask Vasco about your plan
      </h2>
      <ul className="mt-3 space-y-1">
        {questions.map((question) => (
          <li key={question}>
            <Link
              to={`/ai-advisor?ask=${encodeURIComponent(question)}`}
              className="flex min-h-[44px] items-center justify-between gap-3 rounded px-2 -mx-2 text-sm text-gray-800 hover:bg-gray-50"
            >
              {question}
              <ArrowRight className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden />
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
  return (
    <section aria-labelledby="adviser-title" className={CARD}>
      <h2 id="adviser-title" className={CARD_TITLE}>
        Your adviser
      </h2>
      <p className="mt-3 text-base font-medium text-gray-900">
        {assigned ? name : 'The Navigate Wealth team'}
      </p>
      <p className="text-sm text-gray-600">
        {lastReviewedAt ? `Last review ${formatDay(lastReviewedAt)}` : 'No review meeting yet'}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild variant="outline" className="min-h-[44px]">
          <Link to="/communication">Message</Link>
        </Button>
        <Button
          className="min-h-[44px] bg-[#6d28d9] text-white hover:bg-[#5b21b6]"
          onClick={onBook}
        >
          Book a meeting
        </Button>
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
      <div className="flex items-center justify-between gap-3">
        <h2 id="documents-title" className={CARD_TITLE}>
          Latest documents
        </h2>
        <Link
          to="/transactions-documents"
          className="inline-flex min-h-[44px] items-center text-sm font-medium text-[#6d28d9] hover:underline"
        >
          All documents
        </Link>
      </div>
      {documents.length === 0 ? (
        <p className="mt-3 text-sm text-gray-600">No documents on your file yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100">
          {documents.map((doc) => (
            <li key={doc.id} className="flex items-center gap-3 py-3">
              <FileText className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-sm text-gray-800">{doc.title}</span>
              <span className="text-xs text-gray-500 whitespace-nowrap">{formatDay(doc.date)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
