import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { tasksKeys } from '../../../../../utils/queryKeys';
import { TasksAPI } from '../api';
import type { Task, TaskComment } from '../types';

export function useTaskComments(taskId: string, task: Task | null | undefined, editable: boolean) {
  const [draft, setDraft] = useState('');
  const client = useQueryClient();
  const created = task?.created_at;
  const key = [...tasksKeys.comments(taskId), created];
  const query = useQuery({
    // Refresh history on board changes without replacing a draft in the same editor.
    queryKey: [
      ...key,
      task?.updated_at,
      task?.last_update_at,
      task?.agent?.state === 'review' ? task.agent.since : undefined,
    ],
    queryFn: () => TasksAPI.getComments(taskId),
    enabled: !!task,
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    meta: { persist: false },
  });
  const change = useMutation({
    mutationKey: key,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: ({ text, stamp }: { text: string; stamp: string }) =>
      TasksAPI.addComment(taskId, text, stamp),
    onSuccess: (added) => {
      // A late reply must not recreate a closed task's cache.
      client.setQueriesData<TaskComment[]>(
        { queryKey: key },
        (current) => current && [added, ...current.filter((item) => item.id !== added.id)],
      );
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: tasksKeys.lists() });
      // Vasco starts on a card that was waiting for a note.
      void client.invalidateQueries({ queryKey: tasksKeys.agent(taskId) });
      toast.success('Update saved');
    },
  });

  const disabled = !editable || !created || !query.isSuccess || change.isPending;
  // Keep typing during a background refresh, but wait for it before posting.
  const canSave = !disabled && !query.isFetching;
  return {
    saved: !!created,
    comments: query.data ?? [],
    // The history list can keep its previous rows. A review cannot use those rows as evidence.
    reviewComments:
      query.isSuccess && !query.isPlaceholderData && !query.isFetching ? query.data : undefined,
    refreshing: query.isFetching,
    draft,
    setDraft,
    disabled,
    canSave,
    saving: change.isPending,
    failed: change.isError,
    loading: query.isLoading,
    retry: query.isError ? () => void query.refetch() : undefined,
    save() {
      const text = draft.trim();
      if (!canSave || !created || !text || client.isMutating({ mutationKey: key })) return;
      change.mutate({ text, stamp: created }, { onSuccess: () => setDraft('') });
    },
  };
}
