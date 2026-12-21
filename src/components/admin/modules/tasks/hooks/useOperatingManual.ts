import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { TaskSkillChange } from '../../../../../shared/operating-manual';
import type { TaskRunChange } from '../../../../../shared/task-runs';
import { taskKeys } from './useTaskQueries';
import { tasksKeys, pendingCountsKeys } from '../../../../../utils/queryKeys';
import { manualApi } from '../api';

const privateQuery = {
  gcTime: 0,
  retry: false,
  meta: { persist: false },
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
};

export function usePublishedSkills(q: string, offset: number) {
  return useQuery({
    ...privateQuery,
    queryKey: tasksKeys.publishedSkills(q, offset),
    queryFn: () => manualApi.published(q, offset),
  });
}

export function useTaskSkill(taskId: string) {
  const client = useQueryClient();
  const queryKey = tasksKeys.skill(taskId);
  const view = useQuery({
    ...privateQuery,
    queryKey,
    queryFn: () => manualApi.task(taskId),
  });
  const change = useMutation({
    mutationKey: queryKey,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: (input: TaskSkillChange) => manualApi.change(taskId, input),
    onSuccess: (data) => {
      client.setQueriesData({ queryKey, exact: true }, data);
      toast.success(data.link ? 'Skill linked' : 'Skill link removed');
    },
    onSettled: async (_, __, input) => {
      await Promise.all([
        client.invalidateQueries({ queryKey }),
        input.createChecklist &&
          client.invalidateQueries({ queryKey: tasksKeys.checklist(taskId) }),
      ]);
    },
  });
  return { view, change };
}

export function useTaskRun(taskId: string, linkId: string) {
  const client = useQueryClient();
  const queryKey = tasksKeys.runs(taskId, linkId);
  const view = useQuery({
    ...privateQuery,
    queryKey,
    queryFn: () => manualApi.runs(taskId),
    refetchInterval: ({ state }) => {
      const run = state.data?.run;
      return state.status !== 'error' &&
        run?.valid &&
        run.linkId === linkId &&
        ['queued', 'working', 'review'].includes(run.state)
        ? 5000
        : false;
    },
  });
  const run = view.data?.run;
  useEffect(() => {
    if (!run || (run.linkId === linkId && run.state !== 'completed' && run.valid)) return;
    for (const key of [
      taskKeys.lists(),
      taskKeys.stats(),
      pendingCountsKeys.all,
      tasksKeys.dueToday(),
    ])
      void client.invalidateQueries({ queryKey: key });
    void client.invalidateQueries({ queryKey: tasksKeys.skill(taskId), exact: true });
    void client.invalidateQueries({ queryKey: tasksKeys.checklist(taskId) });
  }, [client, taskId, linkId, run]);
  const change = useMutation({
    mutationKey: queryKey,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: (input: TaskRunChange) => manualApi.changeRun(taskId, input),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey });
      client.setQueriesData({ queryKey }, data);
    },
    onError: () => client.invalidateQueries({ queryKey: tasksKeys.skill(taskId) }),
  });
  return { view, change };
}
