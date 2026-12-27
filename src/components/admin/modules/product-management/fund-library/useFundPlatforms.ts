/** useFundPlatforms — which platforms offer each fund, and saving a platform's list. */
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { PlatformLink } from '@/shared/funds/platforms';
import { fundsApi } from '@/utils/funds/fundsApi';
import { productKeys } from '../hooks/queryKeys';

const NONE: PlatformLink[] = [];

export function useFundPlatforms() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: productKeys.fundPlatforms(),
    queryFn: () => fundsApi.platforms(),
    staleTime: 5 * 60 * 1000,
  });
  const save = useMutation({
    mutationFn: fundsApi.importPlatform,
    // The library's key is the start of this one, so both are read again.
    onSettled: () => queryClient.invalidateQueries({ queryKey: productKeys.funds() }),
  });
  const links = query.data?.links ?? NONE;

  /** Each fund's platforms by name, by fund id. */
  const byFund = useMemo(() => {
    const names = new Map<string, string[]>();
    for (const { fundId, platform } of links) {
      const known = names.get(fundId) ?? [];
      if (!known.includes(platform)) names.set(fundId, [...known, platform]);
    }
    return names;
  }, [links]);

  return { links, byFund, isLoading: query.isLoading, error: query.error, save };
}
