/**
 * useInbox — the Inbox list for one view, and the run under review with its
 * two decisions: accept the ticked changes (the sync-run publish call) or
 * reject the run. Either decision refreshes every Inbox view, the run, and
 * the policy data a published change touches.
 *
 * Guidelines §6 — server state in React Query. §11.2 — keys from the registry.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { integrationsKeys } from '../../../../../utils/queryKeys';
import { invalidateAllClientPolicies } from '../../../../../shared/api/clientPolicies';
import { productManagementApi } from '../api';
import { inboxApi } from './inboxApi';
import { isReady, type InboxView } from './inboxModel';

const inboxRoot = [...integrationsKeys.all, 'inbox'] as const;

export function useInboxList(view: InboxView, enabled = true) {
  const list = useQuery({
    queryKey: integrationsKeys.inbox(view),
    queryFn: () => inboxApi.list(view),
    staleTime: 30 * 1000,
    enabled,
  });
  return {
    items: list.data?.items ?? null,
    truncated: list.data?.truncated ?? false,
    waitingByProvider: list.data?.waitingByProvider ?? null,
    waitingCount: list.data?.waitingCount ?? null,
    failed: list.isError,
    error: list.error,
    refetch: list.refetch,
  };
}

/** The waiting count alone, for the tab's badge. Shares the Waiting view's query. */
export function useInboxWaitingCount(enabled: boolean): number | null {
  return useInboxList('waiting', enabled).waitingCount;
}

export function useInboxRun(runId: string | null) {
  const queryClient = useQueryClient();
  const run = useQuery({
    queryKey: integrationsKeys.syncRun(runId),
    queryFn: () => productManagementApi.fetchIntegrationSyncRun(runId as string),
    enabled: !!runId,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: inboxRoot });
    void queryClient.invalidateQueries({ queryKey: integrationsKeys.syncRun(runId) });
  };

  const accept = useMutation({
    mutationFn: (rowIds: string[]) => {
      const current = run.data;
      if (!current) throw new Error('The run is not loaded');
      return productManagementApi.publishIntegrationSyncRun(
        current.id,
        current.providerId,
        current.categoryId,
        rowIds,
      );
    },
    onSuccess: (published, rowIds) => {
      const sent = published.rows.filter((row) => rowIds.includes(row.id));
      const written = sent.filter((row) => row.publishStatus === 'published').length;
      // The server hands a row back when its policy was changed in the meantime,
      // or could not be saved.
      const back = sent.filter(isReady).length;
      const accepted = `${written} ${written === 1 ? 'change' : 'changes'} accepted`;
      if (back === 0) toast.success(accepted);
      else {
        toast.warning(
          `${accepted}, ${back} not written. Check the figures now on the policy, then accept again.`,
        );
      }
      queryClient.setQueryData(integrationsKeys.syncRun(runId), published);
      // A published change lands on client policies and the provider's book.
      void queryClient.invalidateQueries({ queryKey: integrationsKeys.all });
      void invalidateAllClientPolicies(queryClient);
    },
    onError: (error: Error) => toast.error(`The changes could not be accepted: ${error.message}`),
  });

  const reject = useMutation({
    mutationFn: () => inboxApi.reject(runId as string),
    onSuccess: () => {
      toast.success('Rejected. Nothing more from it will be written to a policy.');
      refresh();
    },
    onError: (error: Error) => toast.error(`It could not be rejected: ${error.message}`),
  });

  return {
    run: run.data ?? null,
    loading: run.isLoading,
    failed: run.isError,
    error: run.error,
    accept: accept.mutateAsync,
    accepting: accept.isPending,
    reject: reject.mutateAsync,
    rejecting: reject.isPending,
  };
}

/** Upload a statement for AI to read. On success the Inbox lists it. */
export function useUploadStatement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { file: File; providerId: string; categoryId: string }) =>
      inboxApi.uploadStatement(input.file, input.providerId, input.categoryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: inboxRoot });
    },
  });
}
