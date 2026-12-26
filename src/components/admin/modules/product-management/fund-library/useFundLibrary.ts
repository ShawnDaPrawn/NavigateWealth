/**
 * useFundLibrary — the fund library, archived funds included, and the two
 * writes. The library is small (hundreds of funds at most), so all of it is
 * read, a page at a time, and searched in the browser.
 *
 * Beside it, how many active policies hold each fund (the "Policies"
 * column). That count reads every client's policies, so it is fetched on its
 * own: if it fails, the library still lists.
 *
 * Guidelines §6 — server state in React Query. §11.2 — keys from the registry.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { Fund, FundInput } from '@/shared/funds/fund';
import { fundsApi } from '@/utils/funds/fundsApi';
import { productKeys } from '../hooks/queryKeys';

async function wholeLibrary(): Promise<Fund[]> {
  const funds: Fund[] = [];
  for (;;) {
    const page = await fundsApi.list({ includeArchived: true, offset: funds.length });
    funds.push(...page.funds);
    if (!page.truncated || page.funds.length === 0) return funds;
  }
}

export function useFundLibrary() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: productKeys.funds(),
    queryFn: wholeLibrary,
    staleTime: 5 * 60 * 1000,
  });

  const usage = useQuery({
    queryKey: productKeys.fundUsage(),
    queryFn: () => fundsApi.usage(),
    staleTime: 5 * 60 * 1000,
  });

  const save = useMutation({
    mutationFn: ({ id, input, archived }: { id?: string; input: FundInput; archived?: boolean }) =>
      id ? fundsApi.update(id, input, archived ?? false) : fundsApi.create(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: productKeys.funds() }),
  });

  return {
    funds: query.data ?? ([] as Fund[]),
    /** By fund id; null until read, or when it could not be. */
    policyCounts: usage.data?.counts ?? null,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    save: save.mutateAsync,
    isSaving: save.isPending,
  };
}
