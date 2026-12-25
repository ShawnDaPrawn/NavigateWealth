/**
 * The client's Home: their view of the Overview the adviser sees in Client
 * Management, with the same cards in the client's words.
 *
 *   greeting and "Download my report"
 *   ┌ Your financial position: net worth · invested · premiums · health ┐
 *   ├ What's next · Your plan · Your policies ──┬ adviser · Vasco ─────┤
 *   │                                           │ budget · documents   │
 *   └───────────────────────────────────────────┴──────────────────────┘
 *
 * "What's next" holds what is waiting for the client (a form to sign, a
 * request in progress) with the overview's own items for them.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { FileSignature, Send } from 'lucide-react';
import { format } from 'date-fns';
import { useQuery } from '@tanstack/react-query';
import {
  AttentionCard,
  PlanTable,
  PortfolioCard,
  PositionHero,
  planRowsFor,
  type AttentionItem,
  type ClientOverviewData,
} from '../../admin/modules/client-management';
import { useClientEnvelopes } from '../../admin/modules/esign';
import { signaturesWaiting } from './homeSignatures';
import { usePortfolioSummary } from '../../pages/portfolio/hooks';
import { useFnaBatchStatus } from '@/shared/fna-intake/hooks/useFnaBatchStatus';
import {
  changeRequestKeys,
  listChangeRequests,
} from '../../pages/productsServices/changeRequestApi';
import { ConsultationModal } from '../../modals/ConsultationModal';
import { deriveHomeFacts } from './homeFacts';
import { deriveHomePlan, formatDay, planSummary } from './homePlan';
import {
  AdviserCard,
  AskVascoCard,
  BudgetCard,
  LatestDocumentsCard,
  type HomeDocument,
} from './HomeCards';
import type { WaitingItem } from './WaitingCard';
import { ReportDownload } from '../report/ReportDownload';
import { BTN_S, H1, LBL, LEDE } from '../ui/nw';
import { profileBudget } from '@/shared/budget/budgetSplit';

/** The adviser the portfolio summary names when none is assigned. */
const UNASSIGNED_ADVISER = 'Your Navigate Wealth Adviser';

const OPEN_REQUEST = new Set(['new', 'pending']);

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export interface HomeSummaryProps {
  overview: ClientOverviewData;
  clientId: string;
  firstName: string;
  email?: string;
}

export function HomeSummary({ overview, clientId, firstName, email }: HomeSummaryProps) {
  const [bookingOpen, setBookingOpen] = useState(false);
  const { data: portfolio, error: portfolioError } = usePortfolioSummary(clientId);
  // The overview's own needs-analysis query (same key): whether it failed, so
  // the report can say why it cannot be made.
  const reviews = useFnaBatchStatus(clientId);
  const fnaFailed = reviews.isError || overview.fnaStatuses.some((item) => item.status === 'error');
  const pending = overview.fnaStatuses.some((item) => item.loading);
  const reviewsReady = !fnaFailed && !pending;
  const { data: envelopes = [] } = useClientEnvelopes(clientId, !!clientId, email);
  const { data: requests = [] } = useQuery({
    queryKey: changeRequestKeys.mine,
    queryFn: listChangeRequests,
    staleTime: 60 * 1000,
  });

  const navigate = useNavigate();
  const plan = useMemo(() => deriveHomePlan(deriveHomeFacts(overview)), [overview]);

  const adviser = portfolio?.adviserDetails;
  const assigned = !!adviser?.name && adviser.name !== UNASSIGNED_ADVISER;
  const adviserFirstName = assigned ? adviser?.name.split(' ')[0] : undefined;

  const waiting: WaitingItem[] = [
    ...signaturesWaiting(envelopes, { clientId, email }).map((e) => ({
      id: `sign-${e.id}`,
      kind: 'Sign' as const,
      title: e.title,
      detail: e.sentAt ? `Sent ${formatDay(e.sentAt)}` : undefined,
      action: 'Review and sign',
      href: e.href,
    })),
    ...requests
      .filter((r) => OPEN_REQUEST.has(r.status))
      .map((r) => ({
        id: `request-${r.id}`,
        kind: 'In progress' as const,
        title: `${r.changeTypeLabel} on your ${[r.provider, r.productName].filter(Boolean).join(' ') || r.serviceLabel}`,
        detail: `Sent ${formatDay(r.submittedAt)}`,
        action: 'Track',
        href: '/products-services-dashboard',
      })),
  ];

  const documents: HomeDocument[] = (portfolio?.recentDocuments ?? [])
    .filter((d) => d.uploaded)
    .slice(0, 3)
    .map((d) => ({ id: d.id, title: d.documentType, date: d.uploadDate }));

  const questions =
    plan.state === 'none'
      ? [
          'What does my life cover pay out?',
          'What am I paying each month?',
          'Where is my tax certificate?',
        ]
      : [
          'Am I saving enough to retire?',
          'What does my life cover pay out?',
          'Where is my tax certificate?',
        ];

  // The budget the client keeps on their profile, with the premiums and
  // repayments the platform knows, as Profile → Budget adds it up.
  const budget = profileBudget(overview.profile, portfolio?.policyBudgetExpenses);

  const now = new Date();
  const openBooking = () => setBookingOpen(true);
  const clientName =
    [portfolio?.clientData?.firstName, portfolio?.clientData?.lastName]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(' ') || firstName;

  // What is waiting for the client leads "What's next": a form to sign
  // first, then a request the firm is working on.
  const waitingItems: AttentionItem[] = waiting.map((w) => ({
    id: w.id,
    priority: w.kind === 'Sign' ? 'urgent' : 'attention',
    category: w.kind === 'Sign' ? 'compliance' : 'renewal',
    kind: w.kind === 'Sign' ? 'To sign' : 'Your request',
    title: w.title,
    detail: w.detail,
    icon: w.kind === 'Sign' ? FileSignature : Send,
  }));
  const waitingById = new Map(waiting.map((w) => [w.id, w]));
  const actionFor = (item: AttentionItem) => {
    const w = waitingById.get(item.id);
    if (w) return { label: w.action, to: w.href };
    switch (item.category) {
      case 'fna':
      case 'coverage':
        return { label: 'Book a review', run: openBooking };
      case 'renewal':
        return { label: 'See your policies', to: '/products-services-dashboard' };
      case 'profile':
        return { label: 'Update your details', to: '/profile' };
      case 'compliance':
        return { label: 'Open documents', to: '/transactions-documents' };
      default:
        return undefined;
    }
  };

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className={LBL}>{format(now, 'EEEE d MMMM yyyy')}</p>
          <h1 className={H1}>
            {greeting(now)}, {firstName}
          </h1>
          <p className={LEDE}>
            {fnaFailed
              ? 'We could not load your review status.'
              : pending
                ? 'Loading your review status…'
                : planSummary(plan, adviserFirstName)}
            {waiting.length > 0 &&
              ` ${waiting.length === 1 ? 'One thing is' : `${waiting.length} things are`} waiting for you.`}
          </p>
          {fnaFailed && (
            <button
              type="button"
              className={`${BTN_S} self-start`}
              disabled={reviews.isFetching}
              onClick={() => void reviews.refetch()}
            >
              {reviews.isFetching ? 'Retrying' : 'Retry reviews'}
            </button>
          )}
        </div>
        <ReportDownload
          clientName={clientName}
          holdings={portfolio?.productHoldings ?? []}
          plan={plan}
          overview={{
            ...overview,
            loadError: overview.loadError ?? portfolioError,
            fnaFailed,
            budget,
          }}
          adviser={assigned ? adviser?.name : undefined}
          waiting={waiting}
          ready={!!portfolio}
        />
      </header>

      <PositionHero overview={overview} clientId={clientId} audience="client" />

      <div className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
        <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
          <AttentionCard
            incomplete={!reviewsReady}
            audience="client"
            items={[
              ...waitingItems,
              ...overview.actionItems.filter(
                (item) => reviewsReady || (item.category !== 'fna' && item.category !== 'coverage'),
              ),
            ]}
            actionFor={actionFor}
          />
          {reviewsReady && (
            <PlanTable
              rows={planRowsFor(overview, 'client')}
              audience="client"
              onOpen={openBooking}
            />
          )}
          <PortfolioCard
            overview={overview}
            title="Your policies"
            openLabel="See your policies"
            empty="Your adviser adds your policies to your record."
            onOpen={() => navigate('/products-services-dashboard')}
          />
        </div>
        <aside
          aria-label="Your adviser and more"
          className="grid min-w-0 grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-1"
        >
          <AdviserCard
            name={adviser?.name ?? ''}
            assigned={assigned}
            lastReviewedAt={plan.lastReviewedAt}
            reviewDateUnknown={!reviewsReady || plan.reviewedCount > 0}
            onBook={openBooking}
          />
          <AskVascoCard questions={questions} />
          <BudgetCard split={budget} />
          <LatestDocumentsCard documents={documents} />
        </aside>
      </div>

      <ConsultationModal isOpen={bookingOpen} onClose={() => setBookingOpen(false)} />
    </div>
  );
}
