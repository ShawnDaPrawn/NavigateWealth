/**
 * The will builder's setting: whether clients may use it.
 *
 * The setting lives with the will builder's own Edge Function
 * (`GET` and `POST /wills/setting`, admins only), and every change is written
 * to the audit trail there. The cache keeps what the server answered, so the
 * switch shows the setting as it is, not as it was asked to be.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { willsApi } from '../../../../../utils/wills/willsApi';
import { QUERY_STALE_TIME } from '../constants';
import { aiManagementKeys } from './queryKeys';

export function useWillBuilderSetting() {
  return useQuery({
    queryKey: aiManagementKeys.willBuilder(),
    queryFn: () => willsApi.setting(),
    staleTime: QUERY_STALE_TIME,
  });
}

export function useSetWillBuilder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (enabled: boolean) => willsApi.saveSetting(enabled),
    onSuccess: (setting) => {
      queryClient.setQueryData(aiManagementKeys.willBuilder(), setting);
      toast.success(`The will builder is ${setting.enabled ? 'on' : 'off'} for clients`);
    },
    onError: () => {
      toast.error('The will builder could not be changed. It is as it was.');
    },
  });
}
