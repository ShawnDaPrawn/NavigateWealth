/**
 * Policies — everything the client holds through Navigate Wealth, one table per
 * area, and anything they have asked the practice to change.
 *
 * Each area carries the adviser's verdict from a published needs analysis, the
 * same one Home shows (`portal/home/useClientPlan.ts`). A policy opens on its
 * area's page, which shows every field the practice holds. The client gives an
 * instruction on any policy; it is filed as a change request. "Download
 * schedule" gives them every policy as a landscape PDF, as at that moment.
 *
 * Guidelines refs: §8.5 (no filler), §8.7 (phone and desktop equal)
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { BrandPageLoader } from '../ui/brand-loader';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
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
import { YourRequests } from './productsServices/YourRequests';
import { ScheduleDownload } from './productsServices/schedule/ScheduleDownload';
import { changeRequestKeys, listChangeRequests } from './productsServices/changeRequestApi';
import {
  PLAN_AREA_FOR_SERVICE,
  buildPoliciesView,
  countText,
  holdingsWithOpenRequests,
} from './productsServices/policiesView';
import type { ServiceModule } from './productsServices/serviceModules';

const hasDiscovery = (module: ServiceModule) => !!quoteServiceIdToFnaDomain(module.id);

function Total({ label, value, meta }: { label: string; value: number | null; meta: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 px-5 py-4">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="text-xl font-semibold tabular-nums text-gray-900">
        {value === null ? '—' : formatCurrencyWhole(value)}
      </span>
      <span className="text-xs text-gray-500">{meta}</span>
    </div>
  );
}

function PoliciesPage({ user }: { user: AppUser }) {
  const client = useMemo(() => clientFromUser(user), [user]);
  const { plan, overview } = useClientPlanAndOverview(client);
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

  const areaFor = (module: ServiceModule | null) => {
    const id = module ? PLAN_AREA_FOR_SERVICE[module.id] : undefined;
    return id ? plan?.areas.find((area) => area.id === id) : undefined;
  };
  const discoveryDomain = discoveryFor ? quoteServiceIdToFnaDomain(discoveryFor.id) : undefined;
  const { totals } = view;
  const risk = plan?.areas.find((area) => area.id === 'risk');
  const lifeNeed = risk && risk.status !== 'not-reviewed' ? risk.against : undefined;

  return (
    <div className="min-h-screen bg-[#f8f9fb]">
      <div className="mx-auto flex max-w-screen-xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="text-3xl text-gray-900" style={{ fontFamily: 'var(--nw-font-serif)' }}>
              Policies
            </h1>
            <p className="text-sm text-gray-600 sm:text-base">
              Everything you hold through Navigate Wealth, and anything you have asked us to change.
            </p>
          </div>
          <div className="flex flex-wrap items-start gap-3">
            {totals.count > 0 && (
              <ScheduleDownload
                clientName={clientName}
                holdings={holdings}
                plan={plan}
                overview={overview}
              />
            )}
            {view.sections.some((section) => section.module) && (
              <button
                type="button"
                onClick={() => setInstructionOpen(true)}
                className="inline-flex min-h-[44px] items-center rounded bg-[#6d28d9] px-4 text-sm font-medium text-white hover:bg-[#5b21b6]"
              >
                Give an instruction
              </button>
            )}
          </div>
        </header>

        <YourRequests />

        {isLoading ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading your policies">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-lg border border-gray-200 bg-white"
              />
            ))}
          </div>
        ) : isError ? (
          <div className="rounded-lg border border-gray-200 bg-white px-5 py-6">
            <p className="font-medium text-gray-900">Your policies could not be loaded.</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="mt-3 inline-flex min-h-[44px] items-center rounded border border-gray-200 px-3 text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            {totals.count === 0 ? (
              <EmptyPolicyState />
            ) : (
              <section
                aria-label="Totals"
                className="grid grid-cols-1 divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x"
              >
                <Total
                  label="Premiums a month"
                  value={totals.premiums}
                  meta={`Across ${countText(totals.count, 'policy', 'policies')}`}
                />
                <Total
                  label="Life cover"
                  // The client's own life cover, as Home counts it: the life
                  // bucket also holds disability, severe illness and business cover.
                  value={plan ? plan.lifeCover : null}
                  meta={lifeNeed ?? 'Your own life cover'}
                />
                <Total
                  label="Retirement savings"
                  value={totals.retirement.value}
                  meta={`Across ${countText(totals.retirement.count, 'fund', 'funds')}`}
                />
                <Total
                  label="Investments"
                  value={totals.investments.value}
                  meta={`Across ${countText(totals.investments.count, 'investment', 'investments')}`}
                />
              </section>
            )}

            {view.sections.map((section) => (
              <PolicyAreaSection
                key={section.module?.id ?? 'other'}
                section={section}
                area={areaFor(section.module)}
                openRequests={openRequests}
                onQuote={setQuoteFor}
                onDiscovery={
                  section.module && hasDiscovery(section.module) ? setDiscoveryFor : undefined
                }
              />
            ))}

            <NotHeldCard
              modules={view.notHeld}
              onQuote={setQuoteFor}
              onDiscovery={setDiscoveryFor}
              hasDiscovery={hasDiscovery}
            />
          </>
        )}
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
    return <BrandPageLoader title="Loading your policies" message="One moment." />;
  }
  return <PoliciesPage user={user} />;
}

export default ProductsServicesDashboardPage;
