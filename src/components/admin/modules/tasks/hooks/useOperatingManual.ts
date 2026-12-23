import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { TaskSkillChange } from '../../../../../shared/operating-manual';
import { tasksKeys } from '../../../../../utils/queryKeys';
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
