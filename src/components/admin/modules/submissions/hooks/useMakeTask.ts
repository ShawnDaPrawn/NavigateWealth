/** Make the task that handles a submission. */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { pendingCountsKeys, submissionsKeys, tasksKeys } from '@/utils/queryKeys';
import { submissionsApi } from '../api';
import type { Submission } from '../types';

export function useMakeTask(onMade: (submission: Submission) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => submissionsApi.makeTask(id),
    onSuccess: ({ made, data }) => {
      onMade(data);
      toast.success(made ? 'Task made' : 'This submission already has a task', {
        description: made ? 'It is in To do.' : undefined,
      });
    },
    onError: (error) => toast.error("Couldn't make the task", { description: error.message }),
    onSettled: () => {
      for (const queryKey of [tasksKeys.all, pendingCountsKeys.all])
        void queryClient.invalidateQueries({ queryKey });
      // The button stays busy until the page shows the task.
      return queryClient.invalidateQueries({ queryKey: submissionsKeys.all });
    },
  });
}
