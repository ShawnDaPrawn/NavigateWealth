import { useMemo } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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

const byTask = (data: Awaited<ReturnType<typeof taskClientApi.board>>) =>
  new Map(data.links.map((link) => [link.taskId, link.client]));

/**
 * The client named on each board card, by task id. Undefined for staff without
 * Clients access. It is read again when a task is added or removed, when this
 * person changes a link, and every minute while the board is open, like the board,
 * so a link someone else changed shows too. A screen that does not always need
 * them says when it does with `wanted`.
 */
export function useBoardClients(tasks: Task[], wanted = true) {
  const { allowed } = useTaskClientAccess();
  const viewer = useAuth().user?.id;
  const board = useMemo(() => {
    const open = tasks.filter((task) => task.status !== 'archived');
    return (
      open.length + ':' + open.reduce((last, t) => (t.created_at > last ? t.created_at : last), '')
    );
  }, [tasks]);
  const query = useQuery({
    ...privateQuery,
    queryKey: [...tasksKeys.boardClients(), viewer, board],
    queryFn: ({ signal }) => taskClientApi.board(signal),
    enabled: wanted && allowed && !!viewer,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    select: byTask,
  });
  return allowed && viewer ? query.data : undefined;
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
        [
          key,
          tasksKeys.comments(task.id),
          tasksKeys.forClient(),
          tasksKeys.boardClients(),
          tasksKeys.lists(),
        ].map((queryKey) => cache.invalidateQueries({ queryKey })),
      );
    },
  });
  return { view: allowed ? view : null, change, edit };
}
