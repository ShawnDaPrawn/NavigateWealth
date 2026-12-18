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
import { BTN_P, BTN_S, CARD, H1, LBL, LEDE, META, PAGE } from '../portal/ui/nw';

const hasDiscovery = (module: ServiceModule) => !!quoteServiceIdToFnaDomain(module.id);

function Total({ label, value, meta }: { label: string; value: number | null; meta: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 px-4 py-4 sm:px-5">
      <span className={LBL}>{label}</span>
      <span className="text-[24px] leading-[30px] tracking-[-0.01em] whitespace-nowrap text-[#0d1626] tabular-nums sm:text-[28px] sm:leading-[34px]">
        {value === null ? '—' : formatCurrencyWhole(value)}
      </span>
      <span className={META}>{meta}</span>
    </div>
  );
}

/** Requests the practice has not closed: "1 in progress" beside Instructions. */
const OPEN_STATUS = new Set(['new', 'pending']);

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
  const [tab, setTab] = useState<'policies' | 'instructions'>('policies');
  const requestCount = requests?.length ?? 0;
  const inProgress = (requests ?? []).filter((r) => OPEN_STATUS.has(r.status)).length;
  const showing = requestCount > 0 ? tab : 'policies';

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
            {totals.count > 0 && (
              <ScheduleDownload
                clientName={clientName}
                holdings={holdings}
                plan={plan}
                overview={overview}
              />
            )}
            {view.sections.some((section) => section.module) && (
              <button type="button" onClick={() => setInstructionOpen(true)} className={BTN_P}>
                Give an instruction
              </button>
            )}
          </div>
        </header>

        {requestCount > 0 && (
          <div
            role="tablist"
            aria-label="Policies or instructions"
            className="flex gap-6 overflow-x-auto border-b border-[#e2ddd3]"
          >
            {(
              [
                ['policies', 'Policies', totals.count > 0 ? String(totals.count) : ''],
                ['instructions', 'Instructions', inProgress > 0 ? `${inProgress} in progress` : ''],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={showing === id}
                onClick={() => setTab(id)}
                className={`-mb-px inline-flex min-h-[44px] items-center gap-2 border-b-2 text-[14px] whitespace-nowrap ${
                  showing === id
                    ? 'border-[#6d28d9] font-semibold text-[#0d1626]'
                    : 'border-transparent font-medium text-[#3d4556] hover:text-[#0d1626]'
                }`}
              >
                {label}
                {count && <span className={META}>{count}</span>}
              </button>
            ))}
          </div>
        )}

        {showing === 'instructions' ? (
          <YourRequests />
        ) : isLoading ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading your policies">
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
        ) : (
          <>
            {totals.count === 0 ? (
              <EmptyPolicyState />
            ) : (
              <section
                aria-label="Totals"
                className={`${CARD} grid grid-cols-2 divide-[#ece7de] lg:grid-cols-4 lg:divide-x`}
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
    return <BrandPageLoader title="Loading your policies" />;
  }
  return <PoliciesPage user={user} />;
}

export default ProductsServicesDashboardPage;
