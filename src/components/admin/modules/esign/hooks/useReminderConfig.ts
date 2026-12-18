/**
 * An envelope's reminder settings: read once per envelope, saved in one
 * request when the admin presses Save. The panel used to save on every
 * keystroke, disabling the box mid-typing and toasting each digit.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { esignApi } from '../api';
import type { ReminderConfig } from '../types';
import { esignKeys } from '../../../../../utils/queryKeys';

export function useReminderConfig(envelopeId: string) {
  return useQuery({
    queryKey: esignKeys.reminderConfig(envelopeId),
    queryFn: async () => (await esignApi.getReminderConfig(envelopeId)).config,
    retry: false,
  });
}

export function useSaveReminderConfig(envelopeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (updates: Partial<ReminderConfig>) =>
      esignApi.updateReminderConfig(envelopeId, updates),
    onSuccess: ({ config }) => {
      queryClient.setQueryData(esignKeys.reminderConfig(envelopeId), config);
      toast.success('Reminders saved');
    },
  });
}
