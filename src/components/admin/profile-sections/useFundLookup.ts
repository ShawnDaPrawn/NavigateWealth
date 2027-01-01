/**
 * The fund library as a lookup by id, for the policy form's fund picker and
 * the schedule's Funds blocks. Archived funds are included, so a policy holding
 * an archived fund still reads its figures.
 *
 * The list stops at 500 funds (`truncated`). Pass the ids a policy holds, and
 * any of them the list lacks are fetched by id, so a fund beyond the first
 * page is never taken for one that is not in the library.
 *
 * It is kept under a name of its own. The Fund library tab keeps every page,
 * without `truncated`, so neither can read the other's list. A change to a fund
 * renews both.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import type { Fund } from '@/shared/funds/fund';
import { fundsApi } from '@/utils/funds/fundsApi';
import { productKeys } from '@/utils/queryKeys';

const NO_IDS: readonly string[] = [];

export function useFundLookup(heldIds: readonly (string | null)[] = NO_IDS) {
  const query = useQuery({
    queryKey: productKeys.fundsFirstPage(),
    queryFn: () => fundsApi.list({ includeArchived: true }),
    staleTime: 5 * 60 * 1000,
  });
  const funds = query.data?.funds;
  const truncated = query.data?.truncated ?? false;

  const listed = useMemo(() => new Set((funds ?? []).map((fund) => fund.id)), [funds]);
  const missing = truncated
    ? [...new Set(heldIds.filter((id): id is string => !!id && !listed.has(id)))].sort()
    : [];
  const extra = useQuery({
    queryKey: productKeys.fundsByIds(missing.join(',')),
    queryFn: () => fundsApi.byIds(missing),
    staleTime: 5 * 60 * 1000,
    enabled: missing.length > 0,
  });
  const extraFunds = missing.length > 0 ? extra.data?.funds : undefined;

  const byId = useMemo(
    () => new Map([...(funds ?? []), ...(extraFunds ?? [])].map((fund) => [fund.id, fund])),
    [funds, extraFunds],
  );
  return {
    /** Funds still in use, for picking. */
    active: useMemo(() => (funds ?? []).filter((fund) => !fund.archived), [funds]) as Fund[],
    byId: byId as ReadonlyMap<string, Fund>,
    /** The list stopped short: search the server for anything not in `active`. */
    truncated,
    isLoading: query.isLoading || (missing.length > 0 && extra.isLoading),
    failed: query.isError || (missing.length > 0 && extra.isError),
  };
}
