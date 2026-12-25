/** What another screen shows of a card: its title, due date, checklist and history. */
import { useQuery } from '@tanstack/react-query';
import { tasksKeys } from '../../../../../utils/queryKeys';
import { useCurrentUserPermissions } from '../../personnel/shell';
import { TasksAPI } from '../api';
import type { TaskComment } from '../types';

export interface TaskGlance {
  title: string;
  due: string | null;
  checklist: { done: number; total: number };
  /** Oldest first. */
  history: TaskComment[];
}

async function glanceAt(id: string): Promise<TaskGlance> {
  const [task, checklist, history] = await Promise.all([
    TasksAPI.getTask(id),
    TasksAPI.getChecklist(id),
    TasksAPI.getComments(id),
  ]);
  return {
    title: task.title,
    due: task.due_date,
    checklist: {
      done: checklist.filter(({ completed }) => completed).length,
      total: checklist.length,
    },
    history: [...history].reverse(),
  };
}

/** Null without the To-Do permission. */
export function useTaskGlance(taskId: string | undefined) {
  const { permissions, canDo } = useCurrentUserPermissions();
  // The navigation shell grants view while resolving access. Wait for the server response.
  const allowed = !!taskId && !!permissions && canDo('tasks', 'view');
  const query = useQuery({
    queryKey: [...tasksKeys.detail(taskId ?? ''), 'glance'],
    queryFn: () => glanceAt(taskId!),
    enabled: allowed,
    // Someone else, or an agent, may be working on it.
    staleTime: 0,
    gcTime: 0,
    retry: false,
    meta: { persist: false },
  });
  return allowed ? query : null;
}
