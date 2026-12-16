import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '../../../../auth/AuthContext';
import { tasksKeys } from '../../../../../utils/queryKeys';
import { useCurrentUserPermissions } from '../../personnel/shell';
import { taskClientApi } from '../taskClientApi';
import type { Task } from '../types';

const privateQuery = {
  gcTime: 0,
  retry: false,
  meta: { persist: false },
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
};

function useTaskClientAccess() {
  const { permissions, canDo } = useCurrentUserPermissions();
  // The navigation shell grants view while resolving access. Wait for the server response.
  const allowed = !!permissions && canDo('clients', 'view') && canDo('tasks', 'view');
  return { allowed, edit: allowed && canDo('tasks', 'edit') };
}

export function useClientTasks(clientId: string) {
  const { allowed } = useTaskClientAccess();
  const viewer = useAuth().user?.id;
  const query = useQuery({
    ...privateQuery,
    queryKey: [...tasksKeys.forClient(), clientId, viewer],
    queryFn: ({ signal }) => taskClientApi.related(clientId, signal),
    enabled: allowed && !!viewer && !!clientId,
  });
  return allowed && viewer && clientId ? query : null;
}

export function useClientOptions(viewer: string, q: string) {
  return useQuery({
    ...privateQuery,
    queryKey: tasksKeys.clientOptions(viewer, q),
    queryFn: ({ signal }) => taskClientApi.search(q, signal),
    enabled: q.length >= 2,
  });
}

export function useTaskClient(task: Task, viewer: string) {
  const { allowed, edit } = useTaskClientAccess();
  const cache = useQueryClient();
  const key = tasksKeys.client(task.id);
  const view = useQuery({
    ...privateQuery,
    queryKey: [...key, task.created_at, viewer],
    queryFn: ({ signal }) => taskClientApi.read(task.id, signal),
    enabled: allowed,
  });
  const change = useMutation({
    mutationKey: key,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: (input: Parameters<typeof taskClientApi.change>[1]) =>
      taskClientApi.change(task.id, input),
    onSuccess: (_, input) => {
      toast.success(input.clientId ? 'Client linked' : 'Client unlinked');
    },
    onSettled: async () => {
      await Promise.all(
        [key, tasksKeys.comments(task.id), tasksKeys.forClient(), tasksKeys.lists()].map(
          (queryKey) => cache.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
  return { view: allowed ? view : null, change, edit };
}
