/**
 * Client Dashboard Home Page
 *
 * The client's plan at a glance (`portal/home/HomeSummary.tsx`), then the
 * detail panels of the overview: charts, policies, net worth, documents,
 * family and activity. Both read one load of the client's overview figures.
 *
 * Guidelines refs: §3.1 (dependency direction), §7 (presentation layer),
 * §8.3 (UI standards), §8.4 (AI builder guidelines)
 */

import { useMemo } from 'react';
import { useAuth } from '../auth/AuthContext';
import { BrandPageLoader } from '../ui/brand-loader';
import { ClientOverviewTab } from '../admin/modules/client-management';
import type { Client } from '../admin/modules/client-management';
import { TwoFactorPromptModal } from '../portal/TwoFactorPromptModal';
import { HomeSummary } from '../portal/home/HomeSummary';

export function HomeDashboardPage() {
  const { user } = useAuth();

  const clientForOverview = useMemo<Client | null>(() => {
    if (!user) return null;
    return {
      id: user.id,
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      email: user.email,
      phone: undefined,
      idNumber: undefined,
      accountStatus: user.accountStatus || 'approved',
      preferredName: user.firstName || '',
      createdAt: new Date().toISOString(),
      applicationStatus: user.applicationStatus || 'approved',
      accountType: user.accountType || 'personal',
      deleted: false,
      suspended: user.suspended || false,
    };
  }, [user]);

  if (!user || !clientForOverview) {
    return (
      <BrandPageLoader
        title="Loading your dashboard"
        message="Pulling together your latest Navigate Wealth overview."
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f9fb]">
      {/* ── 2FA Prompt (shown once per login if 2FA is not enabled) ── */}
      <TwoFactorPromptModal />

      <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
        <ClientOverviewTab
          client={clientForOverview}
          mode="client"
          summary={(overview) => (
            <HomeSummary
              overview={overview}
              clientId={user.id}
              firstName={user.firstName || 'there'}
              email={user.email}
            />
          )}
        />
      </div>
    </div>
  );
}

export default HomeDashboardPage;
