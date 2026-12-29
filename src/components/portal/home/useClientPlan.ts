/**
 * The signed-in client as the overview reads them, and their plan.
 *
 * Home and Policies both show each area's verdict. They take it from here, so
 * the two pages cannot disagree about what is short and what is on track.
 */
import { useMemo } from 'react';
import { useClientOverviewData } from '@/components/admin/modules/client-management';
import type { Client } from '@/components/admin/modules/client-management';
import type { AppUser } from '@/utils/auth/types';
import { deriveHomeFacts } from './homeFacts';
import { deriveHomePlan, type HomePlan } from './homePlan';

export function clientFromUser(user: AppUser): Client {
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
}

/**
 * The client's plan and the overview it was read from, or nulls while the
 * overview is still loading. The portfolio schedule reads both. There is no
 * plan either when part of the overview could not be read: one worked out
 * without the policies would say the client has no cover, and one without the
 * needs analyses that nobody has reviewed it.
 */
export function useClientPlanAndOverview(client: Client) {
  const overview = useClientOverviewData(client, 'client');
  return useMemo(
    () =>
      overview.loading
        ? { plan: null, overview: null }
        : {
            plan: overview.loadError ? null : deriveHomePlan(deriveHomeFacts(overview)),
            overview,
          },
    [overview],
  );
}

/** The client's plan, or null while it is loading or could not be read. */
export function useClientPlan(client: Client): HomePlan | null {
  return useClientPlanAndOverview(client).plan;
}
