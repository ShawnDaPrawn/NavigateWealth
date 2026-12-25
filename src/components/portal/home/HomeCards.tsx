/**
 * The rail cards on the client's Home: Ask Vasco, the adviser, the budget and
 * the latest documents.
 */
import { Link } from 'react-router';
import { Compass, FileText } from 'lucide-react';
import type { BudgetSplit } from '@/shared/budget/budgetSplit';
import { Meter } from '../ui/NwParts';
import {
  BTN_P,
  BTN_S,
  CARD,
  CARD_B,
  CARD_H,
  H3,
  LINK,
  META,
  ROWS,
  ROW_LINK,
  STRONG,
} from '../ui/nw';
import { formatDay } from './homePlan';
import { rand } from '../ui/money';

/** Rands the way the rest of Home shows them: "R 67 700". */
const formatCurrencyWhole = rand;

export function AskVascoCard({ questions }: { questions: string[] }) {
  return (
    <section aria-labelledby="ask-vasco-title" className={CARD}>
      <div className={CARD_H}>
        <h2 id="ask-vasco-title" className={`${H3} flex items-center gap-2`}>
          <Compass aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-[#6d28d9]" />
          Ask Vasco
        </h2>
        <Link to="/ai-advisor" className={LINK}>
          Open Vasco
        </Link>
      </div>
      <p className={`${META} px-4 pt-3 sm:px-5`}>
        Questions about your plan, answered from your record.
      </p>
      <ul className="flex flex-col px-2 pb-2 pt-1 sm:px-3">
        {questions.map((question) => (
          <li key={question}>
            <Link
              to={`/ai-advisor?ask=${encodeURIComponent(question)}`}
              className="flex min-h-[44px] items-center justify-between gap-3 rounded-md px-2 text-[13.5px] text-[#3d4556] hover:bg-[#f4f1fb] hover:text-[#6d28d9]"
            >
              {question}
              <span aria-hidden="true" className="text-[#6d28d9]">
                →
              </span>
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
  reviewDateUnknown,
  onBook,
}: {
  name: string;
  assigned: boolean;
  lastReviewedAt?: string;
  reviewDateUnknown?: boolean;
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
                : reviewDateUnknown
                  ? 'Review date unavailable'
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
