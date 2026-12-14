import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { pendingCountsKeys, tasksKeys } from '../../../../../utils/queryKeys';
import { manualApi } from '../api';
import type { Task } from '../types';
import { taskKeys } from './useTaskQueries';

// Owned by the module so the request survives the move from a card to the editor.
// Only explicit clicks start work. Opening a link or resuming never writes.
export function useStartTask() {
  const client = useQueryClient();
  const mutationKey = tasksKeys.start();
  const request = useMutation({
    mutationKey,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: (task: Task) =>
      manualApi.start(task.id, { createdAt: task.created_at, updatedAt: task.updated_at }),
    onSuccess: async (result, original) => {
      const list = { queryKey: taskKeys.lists(), exact: true };
      await client.cancelQueries(list);
      client.setQueriesData<Task[]>(list, (tasks) =>
        tasks?.map((task) => (matches(task, original) ? result : task)),
      );
    },
    onSettled: (_, __, task) => {
      for (const queryKey of [
        taskKeys.lists(),
        taskKeys.stats(),
        pendingCountsKeys.all,
        tasksKeys.dueToday(),
        tasksKeys.skill(task.id),
      ])
        void client.invalidateQueries({ queryKey });
    },
  });
  return {
    ...request,
    begin(task: Task) {
      if (
        task.status !== 'new' ||
        task.is_template ||
        client.isMutating({
          mutationKey,
          predicate: (pending) => (pending.state.variables as Task)?.id === task.id,
        })
      )
        return;
      request.mutate(task);
    },
  };
}

function matches(task: Task, original: Task) {
  return (
    task.id === original.id &&
    task.created_at === original.created_at &&
    task.updated_at === original.updated_at &&
    task.status === original.status
  );
}

export type StartTask = ReturnType<typeof useStartTask>;

export function useTaskWork(record: Task | null | undefined, boardStart?: StartTask) {
  const local = useStartTask();
  const start = boardStart ?? local;
  const pending =
    useIsMutating({
      mutationKey: tasksKeys.start(),
      predicate: (request) => (request.state.variables as Task)?.id === record?.id,
    }) > 0;
  const original = start.variables;
  const same =
    record &&
    original &&
    record.id === original.id &&
    record.created_at === original.created_at &&
    record.status === 'new';
  // A refresh after a conflict can change updated_at. Preserve the error for the
  // same task, but never replace that newer version with an older response.
  const result = same && matches(record, original) ? start.data : null;
  const task = result ?? record;
  const delegated = result?.status === 'new';
  const error = same ? start.error : null;
  const working =
    !!task &&
    !task.is_template &&
    (task.status === 'in_progress' || (task.status === 'new' && (pending || delegated || !!error)));
  return {
    task,
    working,
    delegated,
    pending,
    error,
    begin: start.begin,
    release: delegated ? start.reset : undefined,
  };
}
