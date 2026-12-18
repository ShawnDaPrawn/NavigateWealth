/**
 * The top of the client's Home: greeting, money, plan review, Ask Vasco, what
 * is waiting, the adviser, the five plan areas, retirement and documents.
 *
 * Built from the same overview figures the adviser sees (passed in by
 * `ClientOverviewTab`), the portfolio summary (adviser, documents), the
 * client's signature requests and their change requests.
 */
import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { useQuery } from '@tanstack/react-query';
import type { ClientOverviewData } from '../../admin/modules/client-management';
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
  MoneyCard,
  PlanProgressCard,
  type HomeDocument,
} from './HomeCards';
import { PlanAreasCard, RetirementCard, WaitingCard, type WaitingItem } from './PlanCards';
import { ReportDownload } from '../report/ReportDownload';
import { H1, LBL, LEDE } from '../ui/nw';
import { budgetSplit, ownBudgetLines } from '@/shared/budget/budgetSplit';
import { deriveLiabilityBudgetExpenses } from '@/shared/budget/knownBudgetExpenses';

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
  const { data: portfolio } = usePortfolioSummary(clientId);
  // The overview's own needs-analysis query (same key): whether it failed, so
  // the report can say why it cannot be made.
  const fnaFailed = useFnaBatchStatus(clientId).isError;
  const { data: envelopes = [] } = useClientEnvelopes(clientId, !!clientId, email);
  const { data: requests = [] } = useQuery({
    queryKey: changeRequestKeys.mine,
    queryFn: listChangeRequests,
    staleTime: 60 * 1000,
  });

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
  const profile = overview.profile as
    { netIncome?: unknown; budgetExpenses?: unknown; liabilities?: unknown } | null | undefined;
  const budget = budgetSplit(profile?.netIncome, ownBudgetLines(profile?.budgetExpenses), [
    ...deriveLiabilityBudgetExpenses(profile?.liabilities),
    ...(portfolio?.policyBudgetExpenses ?? []),
  ]);

  const now = new Date();
  const openBooking = () => setBookingOpen(true);
  const clientName =
    [portfolio?.clientData?.firstName, portfolio?.clientData?.lastName]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(' ') || firstName;

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className={LBL}>{format(now, 'EEEE d MMMM yyyy')}</p>
          <h1 className={H1}>
            {greeting(now)}, {firstName}
          </h1>
          <p className={LEDE}>
            {planSummary(plan, adviserFirstName)}
            {waiting.length > 0 &&
              ` ${waiting.length === 1 ? 'One thing is' : `${waiting.length} things are`} waiting for you.`}
          </p>
        </div>
        <ReportDownload
          clientName={clientName}
          holdings={portfolio?.productHoldings ?? []}
          plan={plan}
          overview={{ ...overview, fnaFailed }}
          adviser={assigned ? adviser?.name : undefined}
          waiting={waiting}
          ready={!!portfolio}
        />
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-stretch">
        <MoneyCard
          money={{
            netWorth: overview.netWorth,
            own: overview.totalAssets,
            owe: overview.totalLiabilities,
            invested: overview.retirementCurrentValue + overview.investmentCurrentValue,
            premiums: overview.totalAllPremiums,
          }}
        />
        <PlanProgressCard plan={plan} adviserName={adviserFirstName} />
      </div>

      <AskVascoCard questions={questions} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-start">
        <WaitingCard items={waiting} />
        <AdviserCard
          name={adviser?.name ?? ''}
          assigned={assigned}
          lastReviewedAt={plan.lastReviewedAt}
          onBook={openBooking}
        />
      </div>

      <PlanAreasCard plan={plan} adviserName={adviserFirstName} onAskReview={openBooking} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-start">
        <RetirementCard outlook={plan.retirement} onAskReview={openBooking} />
        <BudgetCard split={budget} />
        <LatestDocumentsCard documents={documents} />
      </div>

      <ConsultationModal isOpen={bookingOpen} onClose={() => setBookingOpen(false)} />
    </div>
  );
}
