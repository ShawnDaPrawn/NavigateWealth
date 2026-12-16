/**
 * usePortalAgent — a provider page's "Portal agent" card: the provider's
 * sign-in from the Connections summary (the same query the Integrations tab
 * reads, so the two never disagree), each product's latest job (to follow a
 * run in flight) and its job history (where the last run that read policies
 * is found; a sign-in test moves the latest-job pointer off it).
 *
 * While a sign-in test or a run is in flight the card polls, so it shows the
 * test or run finish without a reload.
 */
import { useQueries, useQuery } from '@tanstack/react-query';
import { integrationsKeys } from '../../../../../utils/queryKeys';
import { productManagementApi } from '../api';
import { isActivePortalJob } from '../integrations/portal-automation/portalHelpers';
import { portalAgentView, signInBeingTested } from '../providerPortal';
import type { ProviderProductRow } from '../providerPage';
import type { PortalProviderConnection, PortalSyncJob } from '../types';

const POLL_MS = 5000;

export function usePortalAgent(providerId: string, rows: ProviderProductRow[]) {
  const connections = useQuery<PortalProviderConnection[]>({
    queryKey: integrationsKeys.portalConnections(),
    queryFn: () => productManagementApi.fetchPortalConnections(),
    staleTime: 60 * 1000,
    refetchInterval: (query) => (signInBeingTested(query.state.data, providerId) ? POLL_MS : false),
  });
  const connection = connections.data?.find((entry) => entry.providerId === providerId);
  const jobs = useQueries({
    queries: rows.map((row) => ({
      queryKey: integrationsKeys.latestPortalJob(providerId, row.categoryId),
      queryFn: () => productManagementApi.fetchLatestPortalJob(providerId, row.categoryId),
      enabled: !!connection,
      staleTime: 60 * 1000,
      refetchInterval: (query: { state: { data?: PortalSyncJob | null } }) =>
        isActivePortalJob(query.state.data) ? POLL_MS : false,
    })),
  });
  const running = jobs.some((query) => isActivePortalJob(query.data));
  const history = useQueries({
    queries: rows.map((row) => ({
      queryKey: integrationsKeys.portalJobHistory(providerId, row.categoryId),
      queryFn: () => productManagementApi.fetchPortalJobHistory(providerId, row.categoryId),
      enabled: !!connection,
      staleTime: 60 * 1000,
      // Read again while a run is in flight, so its outcome shows once it ends.
      refetchInterval: running ? POLL_MS : (false as const),
    })),
  });

  return {
    /** Null while loading, or when the provider has no portal to sign in to. */
    view: connection
      ? portalAgentView({
          connection,
          rows,
          jobs: jobs.map((query) => query.data),
          history: history.map((query) => query.data),
        })
      : null,
    loading: connections.isLoading,
    /** The sign-in could not be read, so whether there is a portal is unknown. */
    connectionsFailed: connections.isError,
    runsFailed: [...jobs, ...history].some((query) => query.isError),
  };
}
