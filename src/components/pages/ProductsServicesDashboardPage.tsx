/**
 * Policies — everything the client holds through Navigate Wealth, laid out as
 * their Home is: the figures across their policies, then one card per area
 * beside a rail with their instructions and the areas they hold nothing in.
 *
 * Each area shows its needs against the client's plan where a needs analysis
 * is published (the same rows as Home's "Your plan"), then its policies. A
 * policy opens on its area's page, which shows every field the practice
 * holds. The client gives an instruction on any policy; it is filed as a
 * change request. "Download schedule" gives them every policy as a landscape
 * PDF, as at that moment.
 *
 * Guidelines refs: §8.5 (no filler), §8.7 (phone and desktop equal)
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { BrandPageLoader } from '../ui/brand-loader';
import type { AppUser } from '@/utils/auth/types';
import {
  getFnaTitleForService,
  quoteServiceIdToFnaDomain,
} from '@/shared/fna-intake/service-fna-mapping';
import { EmptyPolicyState } from '../portal/EmptyPolicyState';
import { PortalQuoteFlowModal } from '../portal/PortalQuoteFlowModal';
import { ServiceFnaModal } from '../portal/ServiceFnaModal';
import { clientFromUser, useClientPlanAndOverview } from '../portal/home/useClientPlan';
import { usePortfolioSummary } from './portfolio/hooks';
import { ChangeRequestDialog } from './productsServices/ChangeRequestDialog';
import { NotHeldCard, PolicyAreaSection } from './productsServices/PolicyAreaSection';
import { PoliciesHero } from './productsServices/PoliciesHero';
import { planRowsFor } from '../admin/modules/client-management';
import { YourRequests } from './productsServices/YourRequests';
import { ScheduleDownload } from './productsServices/schedule/ScheduleDownload';
import { changeRequestKeys, listChangeRequests } from './productsServices/changeRequestApi';
import {
  PLAN_AREA_FOR_SERVICE,
  PLAN_NEEDS_FOR_SERVICE,
  buildPoliciesView,
  holdingsWithOpenRequests,
} from './productsServices/policiesView';
import type { ServiceModule } from './productsServices/serviceModules';
import { BTN_P, BTN_S, CARD, H1, LEDE, PAGE } from '../portal/ui/nw';

const hasDiscovery = (module: ServiceModule) => !!quoteServiceIdToFnaDomain(module.id);

function PoliciesPage({ user }: { user: AppUser }) {
  const client = useMemo(() => clientFromUser(user), [user]);
  const { plan: loadedPlan, overview } = useClientPlanAndOverview(client);
  const plan = overview?.loadError ? null : loadedPlan;
  const { data: portfolio, isLoading, isError, refetch } = usePortfolioSummary(user.id);
  const { data: requests } = useQuery({
    queryKey: changeRequestKeys.mine,
    queryFn: listChangeRequests,
    staleTime: 60 * 1000,
  });

  const holdings = useMemo(() => portfolio?.productHoldings ?? [], [portfolio?.productHoldings]);
  const view = useMemo(() => buildPoliciesView(holdings), [holdings]);
  const openRequests = useMemo(() => holdingsWithOpenRequests(requests), [requests]);

  const [quoteFor, setQuoteFor] = useState<ServiceModule | null>(null);
  const [discoveryFor, setDiscoveryFor] = useState<ServiceModule | null>(null);
  const [instructionOpen, setInstructionOpen] = useState(false);

  const clientName =
    [portfolio?.clientData?.firstName, portfolio?.clientData?.lastName]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(' ') ||
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    user.email;

  // The plan's rows, in the client's words: the same Home draws.
  const planRows = useMemo(
    () => (overview && !overview.loadError ? planRowsFor(overview, 'client') : []),
    [overview],
  );
  const measuredFor = (module: ServiceModule | null) => {
    const needs = module ? PLAN_NEEDS_FOR_SERVICE[module.id] : undefined;
    return needs
      ? planRows.filter((row) => needs.includes(row.need) && row.status !== 'unmeasured')
      : [];
  };
  const discoveryDomain = discoveryFor ? quoteServiceIdToFnaDomain(discoveryFor.id) : undefined;
  const { totals } = view;
  const canInstruct = view.sections.some((section) => section.module);
  // The rail shows once there is something held; before that the areas we
  // can look at run across the page.
  const held = !isLoading && !isError && totals.count > 0;
  // Instructions stay in reach after the last policy goes.
  const hasRequests = (requests?.length ?? 0) > 0;
  const withRail = held || (!isLoading && !isError && hasRequests);
  // Whether the area's needs analysis is published: from the plan, since an
  // area such as investments is reviewed without a measured row.
  const notReviewed = (module: ServiceModule | null) => {
    const id = module ? PLAN_AREA_FOR_SERVICE[module.id] : undefined;
    return !!id && plan?.areas.find((a) => a.id === id)?.status === 'not-reviewed';
  };

  return (
    <div className="min-h-full">
      <div className={PAGE}>
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className={H1}>Policies</h1>
            <p className={LEDE}>
              Everything you hold through Navigate Wealth, and anything you have asked us to change.
            </p>
          </div>
          <div className="flex flex-wrap items-start gap-3">
            {!isError && totals.count > 0 && (
              <ScheduleDownload
                clientName={clientName}
                holdings={holdings}
                plan={plan}
                overview={overview}
                onRetry={overview?.refreshAll}
              />
            )}
            {canInstruct && (
              <button type="button" onClick={() => setInstructionOpen(true)} className={BTN_P}>
                Give an instruction
              </button>
            )}
          </div>
        </header>

        {!isError && totals.count > 0 && (
          <PoliciesHero
            totals={totals}
            lifeCover={plan ? plan.lifeCover : null}
            life={planRows.find((row) => row.need === 'Life cover' && row.status !== 'unmeasured')}
          />
        )}

        <div
          className={`grid grid-cols-1 items-start gap-4 sm:gap-5 ${
            withRail ? 'xl:grid-cols-[minmax(0,1fr)_340px]' : ''
          }`}
        >
          <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
            {isLoading ? (
              <div
                className="flex flex-col gap-4"
                aria-busy="true"
                aria-label="Loading your policies"
              >
                {[0, 1, 2].map((i) => (
                  <div key={i} className={`${CARD} h-28 animate-pulse`} />
                ))}
              </div>
            ) : isError ? (
              <div className={`${CARD} flex flex-col items-start gap-3 px-5 py-6`}>
                <p className="font-semibold text-[#0d1626]">Your policies could not be loaded.</p>
                <button type="button" onClick={() => void refetch()} className={BTN_S}>
                  Try again
                </button>
              </div>
            ) : totals.count === 0 ? (
              <>
                <EmptyPolicyState />
                <NotHeldCard
                  wide
                  modules={view.notHeld}
                  onQuote={setQuoteFor}
                  onDiscovery={setDiscoveryFor}
                  hasDiscovery={hasDiscovery}
                />
              </>
            ) : (
              view.sections.map((section) => (
                <PolicyAreaSection
                  key={section.module?.id ?? 'other'}
                  section={section}
                  measured={measuredFor(section.module)}
                  notReviewed={notReviewed(section.module)}
                  openRequests={openRequests}
                  onQuote={setQuoteFor}
                  onDiscovery={
                    section.module && hasDiscovery(section.module) ? setDiscoveryFor : undefined
                  }
                />
              ))
            )}
          </div>
          {withRail && (
            <aside
              aria-label="Your instructions and more"
              className="grid min-w-0 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-1"
            >
              {(canInstruct || hasRequests) && (
                <YourRequests onNew={canInstruct ? () => setInstructionOpen(true) : undefined} />
              )}
              {held && (
                <NotHeldCard
                  modules={view.notHeld}
                  onQuote={setQuoteFor}
                  onDiscovery={setDiscoveryFor}
                  hasDiscovery={hasDiscovery}
                />
              )}
            </aside>
          )}
        </div>
      </div>

      <PortalQuoteFlowModal
        isOpen={!!quoteFor}
        onClose={() => setQuoteFor(null)}
        serviceId={quoteFor?.id ?? null}
        user={user}
      />

      {discoveryFor && discoveryDomain && (
        <ServiceFnaModal
          open
          onClose={() => setDiscoveryFor(null)}
          clientId={user.id}
          fnaType={discoveryDomain}
          title={getFnaTitleForService(discoveryFor.id) ?? discoveryFor.title}
          description={`Share your ${discoveryFor.shortLabel.toLowerCase()} details, or read the analysis your adviser published.`}
        />
      )}

      <ChangeRequestDialog
        open={instructionOpen}
        onClose={() => setInstructionOpen(false)}
        holdings={holdings}
        clientName={clientName}
      />
    </div>
  );
}

export function ProductsServicesDashboardPage() {
  const { user } = useAuth();
  if (!user) {
    return <BrandPageLoader title="Loading your policies" />;
  }
  return <PoliciesPage user={user} />;
}

export default ProductsServicesDashboardPage;
