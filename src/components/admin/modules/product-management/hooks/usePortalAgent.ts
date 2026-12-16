/**
 * usePortalAgent — a provider page's "Portal agent" card: the provider's
 * sign-in from the Connections summary (the same query the Integrations tab
 * reads, so the two never disagree) and the latest run of each product.
 * While a run is in flight it is polled, so the card shows it finish.
 */
import { useQueries, useQuery } from '@tanstack/react-query';
import { integrationsKeys } from '../../../../../utils/queryKeys';
import { productManagementApi } from '../api';
import { isActivePortalJob } from '../integrations/portal-automation/portalHelpers';
import { portalAgentView } from '../providerPortal';
import type { ProviderProductRow } from '../providerPage';
import type { PortalProviderConnection, PortalSyncJob } from '../types';

export function usePortalAgent(providerId: string, rows: ProviderProductRow[]) {
  const connections = useQuery<PortalProviderConnection[]>({
    queryKey: integrationsKeys.portalConnections(),
    queryFn: () => productManagementApi.fetchPortalConnections(),
    staleTime: 60 * 1000,
  });
  const connection = connections.data?.find((entry) => entry.providerId === providerId);
  const jobs = useQueries({
    queries: rows.map((row) => ({
      queryKey: integrationsKeys.latestPortalJob(providerId, row.categoryId),
      queryFn: () => productManagementApi.fetchLatestPortalJob(providerId, row.categoryId),
      enabled: !!connection,
      staleTime: 60 * 1000,
      refetchInterval: (query: { state: { data?: PortalSyncJob | null } }) =>
        isActivePortalJob(query.state.data) ? 5000 : false,
    })),
  });

  return {
    /** Null while loading, or when the provider has no portal to sign in to. */
    view: connection
      ? portalAgentView({ connection, rows, jobs: jobs.map((query) => query.data) })
      : null,
    loading: connections.isLoading,
    /** The sign-in could not be read, so whether there is a portal is unknown. */
    connectionsFailed: connections.isError,
    runsFailed: jobs.some((query) => query.isError),
  };
}
