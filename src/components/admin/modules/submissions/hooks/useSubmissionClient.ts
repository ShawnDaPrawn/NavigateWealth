/** The client a submission is from, on its page and in the inbox, for staff who may see clients. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { submissionsKeys } from '@/utils/queryKeys';
import { useAuth } from '../../../../auth/AuthContext';
import { useCurrentUserPermissions } from '../../personnel/shell';
import { submissionsApi } from '../api';
import type { Submission } from '../types';

const PRIVATE = { gcTime: 0, retry: false, meta: { persist: false } } as const;

function useClientAccess() {
  const viewer = useAuth().user?.id;
  const { permissions, canDo } = useCurrentUserPermissions();
  // The navigation shell grants view while resolving access. Wait for the server response.
  return { viewer, canDo, allowed: !!viewer && !!permissions && canDo('clients', 'view') };
}

/** Which client each submission in the inbox is from. */
export function useInboxClients() {
  const { viewer, allowed } = useClientAccess();
  return useQuery({
    ...PRIVATE,
    queryKey: [...submissionsKeys.clients(), viewer],
    queryFn: ({ signal }) => submissionsApi.listClients(signal),
    enabled: allowed,
    // As the list itself: a task may have been given another client meanwhile.
    refetchOnMount: 'always',
  });
}

export function useSubmissionClient({ id, task }: Submission) {
  const { viewer, canDo, allowed } = useClientAccess();
  const queryClient = useQueryClient();
  const queryKey = submissionsKeys.client(id);
  const view = useQuery({
    queryKey: [...queryKey, viewer, task?.id],
    queryFn: ({ signal }) => submissionsApi.getClient(id, signal),
    ...PRIVATE,
    enabled: allowed,
  });
  const choose = useMutation({
    mutationFn: (clientId: string | null) => submissionsApi.chooseClient(id, clientId),
    onSuccess: (_, clientId) =>
      toast.success(clientId ? 'Client linked' : 'Not linked to a client'),
    onError: (error) => toast.error("Couldn't change the client", { description: error.message }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: submissionsKeys.clients() });
      return queryClient.invalidateQueries({ queryKey });
    },
  });
  return {
    viewer,
    view: allowed ? view : null,
    choose,
    // Both are what the server asks for, here and on a task.
    canChange: allowed && canDo('tasks', 'edit'),
  };
}
