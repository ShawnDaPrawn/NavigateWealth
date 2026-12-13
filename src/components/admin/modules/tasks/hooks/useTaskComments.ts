import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '../../../../auth/AuthContext';
import { tasksKeys } from '../../../../../utils/queryKeys';
import { TasksAPI } from '../api';
import type { TaskComment } from '../types';

type CommentChange = { text: string } | { removeId: string };

export function useTaskComments(taskId: string, saved: boolean, editable: boolean) {
  const { user } = useAuth();
  const [newComment, setNewComment] = useState('');
  const client = useQueryClient();
  const key = tasksKeys.comments(taskId);
  const query = useQuery({
    queryKey: key,
    queryFn: () => TasksAPI.getComments(taskId),
    enabled: saved,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    meta: { persist: false },
  });
  useEffect(() => {
    if (query.isError) toast.error("Couldn't load the activity");
  }, [query.isError]);

  const change = useMutation({
    mutationKey: key,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: async (action: CommentChange) => {
      if ('removeId' in action) {
        await TasksAPI.deleteComment(taskId, action.removeId);
        return { removeId: action.removeId };
      }
      const author = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() || 'Admin';
      return { added: await TasksAPI.addComment(taskId, action.text, author) };
    },
    onSuccess: ({ added, removeId }) => {
      // Update only an existing query. A late reply must not recreate a closed task's cache.
      client.setQueriesData<TaskComment[]>({ queryKey: key, exact: true }, (current = []) =>
        added
          ? [added, ...current.filter((item) => item.id !== added.id)]
          : current.filter((item) => item.id !== removeId),
      );
    },
    onError: (_, action) =>
      toast.error(
        'removeId' in action
          ? 'Could not delete the comment. Please try again.'
          : 'Could not add the comment. Please try again.',
      ),
  });

  const disabled = !editable || (saved && !query.isSuccess) || query.isFetching || change.isPending;
  return {
    comments: query.data ?? [],
    newComment,
    setNewComment,
    disabled,
    saving: change.isPending,
    isLoadingComments: query.isLoading,
    retry: query.isError ? () => void query.refetch() : undefined,
    handleAddComment() {
      const text = newComment.trim();
      if (disabled || !text || client.isMutating({ mutationKey: key })) return;
      change.mutate({ text }, { onSuccess: () => setNewComment('') });
    },
    handleDeleteComment(removeId: string) {
      if (!disabled && !client.isMutating({ mutationKey: key })) change.mutate({ removeId });
    },
  };
}
