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
import { useFnaBatchStatus } from '@/shared/fna-intake/hooks/useFnaBatchStatus';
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
 * plan either when the policies or the profile could not be read: one worked
 * out without them would say the client has no cover.
 *
 * `overview.fnaFailed` is true when the needs analyses could not be loaded:
 * the overview's statuses then stay `loading`, and a download says why it
 * cannot be made. The query is the overview's own (same key), so this adds
 * no request.
 */
export function useClientPlanAndOverview(client: Client) {
  const overview = useClientOverviewData(client, 'client');
  const fnaFailed = useFnaBatchStatus(client.id).isError;
  const loading = overview.loadingProfile || overview.loadingPolicies;
  return useMemo(
    () =>
      loading
        ? { plan: null, overview: null }
        : {
            plan: overview.loadError ? null : deriveHomePlan(deriveHomeFacts(overview)),
            overview: { ...overview, fnaFailed },
          },
    [loading, overview, fnaFailed],
  );
}

/** The client's plan, or null while it is loading or could not be read. */
export function useClientPlan(client: Client): HomePlan | null {
  return useClientPlanAndOverview(client).plan;
}
