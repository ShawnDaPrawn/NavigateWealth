/**
 * useFundDrafts — new figures waiting for the owner's approval, and what can
 * be done with them. Approving changes the library, so both are read again.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { FundDraft } from '@/shared/funds/draft';
import { fundsApi } from '@/utils/funds/fundsApi';
import { productKeys } from '../hooks/queryKeys';

const NONE: FundDraft[] = [];

export function useFundDrafts() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: productKeys.fundDrafts(),
    queryFn: () => fundsApi.drafts(),
    staleTime: 60 * 1000,
  });
  // The library's key is the start of the drafts' key, so this covers both.
  const onSettled = () => queryClient.invalidateQueries({ queryKey: productKeys.funds() });

  const approve = useMutation({ mutationFn: fundsApi.approveDrafts, onSettled });
  const dismiss = useMutation({ mutationFn: fundsApi.dismissDraft, onSettled });
  const paste = useMutation({ mutationFn: fundsApi.pasteFigures, onSettled });

  return {
    drafts: query.data?.drafts ?? NONE,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    approve: approve.mutateAsync,
    dismiss: dismiss.mutateAsync,
    paste: paste.mutateAsync,
    isBusy: approve.isPending || dismiss.isPending,
    isPasting: paste.isPending,
  };
}
