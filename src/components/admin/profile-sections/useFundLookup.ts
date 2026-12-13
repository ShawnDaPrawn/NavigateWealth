/**
 * The fund library as a lookup by id, for the policy form's fund picker and
 * the schedule's Funds block. It shares its cache with the Fund library tab
 * (`productKeys.funds()`), archived funds included, so a policy holding an
 * archived fund still reads its figures.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import type { Fund } from '@/shared/funds/fund';
import { fundsApi } from '@/utils/funds/fundsApi';
import { productKeys } from '@/utils/queryKeys';

export function useFundLookup(enabled = true) {
  const query = useQuery({
    queryKey: productKeys.funds(),
    queryFn: () => fundsApi.list({ includeArchived: true }),
    staleTime: 5 * 60 * 1000,
    enabled,
  });
  const funds = query.data?.funds;
  const byId = useMemo(() => new Map((funds ?? []).map((fund) => [fund.id, fund])), [funds]);
  return {
    /** Funds still in use, for picking. */
    active: useMemo(() => (funds ?? []).filter((fund) => !fund.archived), [funds]) as Fund[],
    byId: byId as ReadonlyMap<string, Fund>,
    isLoading: query.isLoading,
    failed: query.isError,
  };
}
