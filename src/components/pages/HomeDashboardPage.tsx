/**
 * Client Dashboard Home Page (design: `Main`, `HomePhone`).
 *
 * The client's plan at a glance (`portal/home/HomeSummary.tsx`), from the same
 * overview figures the adviser sees. The adviser's detail panels (charts,
 * balance sheet, family, activity) are not repeated here: each has its own
 * place in the portal, under Policies, Documents and Profile.
 *
 * Guidelines refs: §3.1 (dependency direction), §7 (presentation layer),
 * §8.7 (phone and desktop)
 */

import { useMemo } from 'react';
import { useAuth } from '../auth/AuthContext';
import { BrandPageLoader } from '../ui/brand-loader';
import { useClientOverviewData, type Client } from '../admin/modules/client-management';
import { TwoFactorPromptModal } from '../portal/TwoFactorPromptModal';
import { HomeSummary } from '../portal/home/HomeSummary';
import { clientFromUser } from '../portal/home/useClientPlan';
import { BTN_S, CARD, H2, META, PAGE } from '../portal/ui/nw';

function HomeOverview({
  client,
  clientId,
  firstName,
  email,
}: {
  client: Client;
  clientId: string;
  firstName: string;
  email?: string;
}) {
  const overview = useClientOverviewData(client, 'client');
  const { loadError, error, allPolicies, profile, refreshAll } = overview;

  if (overview.loadingProfile || overview.loadingPolicies) {
    return <BrandPageLoader title="Loading your plan" />;
  }

  // Nothing is shown rather than zeros when the figures could not be loaded.
  if (loadError || (error && allPolicies.length === 0 && !profile)) {
    return (
      <section role="alert" className={`${CARD} flex flex-col items-start gap-3 p-5 sm:p-6`}>
        <h1 className={H2}>Your plan could not be loaded</h1>
        <p className={META}>
          We could not reach your figures just now, so none are shown rather than zeros. Try again
          in a moment.
        </p>
        <button type="button" className={BTN_S} onClick={refreshAll}>
          Try again
        </button>
      </section>
    );
  }

  return (
    <HomeSummary overview={overview} clientId={clientId} firstName={firstName} email={email} />
  );
}

export function HomeDashboardPage() {
  const { user } = useAuth();

  const clientForOverview = useMemo(() => (user ? clientFromUser(user) : null), [user]);

  if (!user || !clientForOverview) {
    return <BrandPageLoader title="Loading your dashboard" />;
  }

  return (
    <div className={PAGE}>
      {/* ── 2FA Prompt (shown once per login if 2FA is not enabled) ── */}
      <TwoFactorPromptModal />
      <HomeOverview
        client={clientForOverview}
        clientId={user.id}
        firstName={user.firstName || 'there'}
        email={user.email}
      />
    </div>
  );
}

export default HomeDashboardPage;
