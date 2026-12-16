/**
 * useProviderProducts — a provider page's "Products and how their data
 * arrives": the policy counts from the portfolio catalogue (one read across
 * every provider) and each product's upload history (one read per product).
 */
import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { integrationsKeys } from '../../../../../utils/queryKeys';
import { productManagementApi } from '../api';
import { productIdsOf, providerProductRows, type ProviderHistoryEntry } from '../providerPage';
import type { Provider } from '../types';

export function useProviderProducts(provider: Provider | undefined) {
  const catalogue = useQuery({
    queryKey: integrationsKeys.portfolioCatalogue(),
    queryFn: () => productManagementApi.fetchPortfolioCatalogue(),
    staleTime: 60 * 1000,
  });
  const categoryIds = useMemo(() => productIdsOf(provider?.categoryIds ?? []), [provider]);
  const histories = useQueries({
    queries: categoryIds.map((categoryId) => ({
      queryKey: integrationsKeys.uploadHistory(provider?.id ?? '', categoryId),
      queryFn: () => productManagementApi.fetchUploadHistory(provider?.id ?? '', categoryId),
      enabled: !!provider,
      staleTime: 60 * 1000,
    })),
  });

  // Cheap to build, so built each render from the queries' current data.
  const history: Record<string, ProviderHistoryEntry[] | undefined> = {};
  categoryIds.forEach((categoryId, i) => {
    history[categoryId] = histories[i]?.data;
  });
  const entry = catalogue.data?.find((p) => p.providerId === provider?.id);
  const rows = providerProductRows({
    categoryIds,
    // An unread catalogue leaves the counts unknown rather than zero; a
    // provider the catalogue lacks holds no policies.
    catalogue: catalogue.data
      ? (entry ?? { providerId: provider?.id ?? '', providerName: '', categories: [] })
      : null,
    history,
  });

  return {
    rows,
    historyFailed: histories.some((query) => query.isError),
    catalogueFailed: catalogue.isError,
  };
}
