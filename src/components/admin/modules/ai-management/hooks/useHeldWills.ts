/**
 * The wills held for an adviser: the list across every client, one will to
 * read, and releasing it.
 *
 * They live with the will builder's own Edge Function: the list is
 * `GET /wills/review`, a will is `GET /wills/drafts/:id`, and releasing one is
 * issuing it (`POST /wills/drafts/:id/issue`), which only an admin may do for
 * a held will and which the server writes to the audit trail.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { willsApi } from '../../../../../utils/wills/willsApi';
import { QUERY_STALE_TIME } from '../constants';
import { aiManagementKeys } from './queryKeys';

export function useHeldWills() {
  return useQuery({
    queryKey: aiManagementKeys.heldWills(),
    queryFn: async () => (await willsApi.held()).wills,
    staleTime: QUERY_STALE_TIME,
  });
}

export function useHeldWill(id: string) {
  return useQuery({
    queryKey: aiManagementKeys.heldWill(id),
    queryFn: () => willsApi.get(id),
    staleTime: QUERY_STALE_TIME,
  });
}

export function useReleaseWill() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => willsApi.issue(id),
    onSuccess: (view) => {
      queryClient.setQueryData(aiManagementKeys.heldWill(view.id), view);
      void queryClient.invalidateQueries({ queryKey: aiManagementKeys.heldWills() });
      toast.success('The will is issued. The client can now print and sign it.');
    },
    onError: () => {
      toast.error('The will could not be issued. Nothing has changed; try again.');
    },
  });
}
