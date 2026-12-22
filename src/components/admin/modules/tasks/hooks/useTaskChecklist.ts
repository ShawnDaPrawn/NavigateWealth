import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DropResult } from '@hello-pangea/dnd';
import { toast } from 'sonner';
import { APIError } from '../../../../../utils/api/client';
import { tasksKeys } from '../../../../../utils/queryKeys';
import { TasksAPI } from '../api';
import type { Task, TaskChecklistItem } from '../types';

export function useTaskChecklist(taskId: string, saved: boolean, editable: boolean) {
  const client = useQueryClient();
  const key = tasksKeys.checklist(taskId);
  const [newChecklistItem, setNewChecklistItem] = useState('');
  const query = useQuery({
    queryKey: key,
    queryFn: () => TasksAPI.getChecklist(taskId),
    enabled: saved,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    meta: { persist: false },
  });
  useEffect(() => {
    if (query.isError) toast.error("Couldn't load the checklist");
  }, [query.isError]);

  const write = useMutation({
    mutationKey: key,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: (items: TaskChecklistItem[]) =>
      TasksAPI.saveChecklist(taskId, items, query.data ?? []),
    onSuccess: (items) => {
      client.setQueriesData({ queryKey: key, exact: true }, items);
      // The board card's count follows without reading the whole board again.
      const done = items.filter((item) => item.completed).length;
      const progress = items.length ? { done, total: items.length } : undefined;
      client.setQueriesData<Task[]>({ queryKey: tasksKeys.lists() }, (list) =>
        Array.isArray(list)
          ? list.map((task) =>
              task.id === taskId ? { ...task, checklist_progress: progress } : task,
            )
          : list,
      );
    },
    onError: (error) => {
      const { details } = error as { details?: unknown };
      const changed = details instanceof APIError && details.statusCode === 409;
      toast.error(
        changed
          ? 'The checklist changed. Check it and try again.'
          : 'Could not save the checklist. Please try again.',
      );
      if (changed) void client.invalidateQueries({ queryKey: key });
    },
  });

  // Saves replace the whole list. Never write over an unread list or race
  // another save. A failed mutation reveals the last confirmed order again.
  const disabled = !editable || (saved && !query.isSuccess) || query.isFetching || write.isPending;
  const [draft, setDraft] = useState<TaskChecklistItem[]>([]);
  const items = saved ? (query.data ?? []) : draft;
  function save(next: TaskChecklistItem[], onSuccess?: () => void) {
    if (disabled || client.isMutating({ mutationKey: key })) return;
    if (next.length > 100) {
      toast.error('A checklist can have up to 100 steps.');
      return;
    }
    if (!saved) {
      setDraft(next);
      onSuccess?.();
      return;
    }
    write.mutate(next, { onSuccess });
  }
  return {
    checklistItems: write.isPending ? write.variables : items,
    newChecklistItem,
    setNewChecklistItem,
    disabled,
    saving: write.isPending,
    isLoading: query.isLoading,
    retry: query.isError ? () => void query.refetch() : undefined,
    handleAddChecklistItem() {
      const text = newChecklistItem.trim();
      if (text)
        save([...items, { id: crypto.randomUUID(), text, completed: false }], () =>
          setNewChecklistItem(''),
        );
    },
    handleToggleChecklistItem(id: string) {
      save(items.map((item) => (item.id === id ? { ...item, completed: !item.completed } : item)));
    },
    handleDeleteChecklistItem(id: string) {
      save(items.filter((item) => item.id !== id));
    },
    handleDragEnd({ source, destination }: DropResult) {
      if (!destination || destination.index === source.index || !items[source.index]) return;
      const next = [...items];
      next.splice(destination.index, 0, ...next.splice(source.index, 1));
      save(next);
    },
  };
}
