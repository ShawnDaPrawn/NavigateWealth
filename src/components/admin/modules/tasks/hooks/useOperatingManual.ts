import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tasksKeys } from '../../../../../utils/queryKeys';
import { manualApi } from '../api';

const key = tasksKeys.manual();
const privateQuery = {
  gcTime: 0,
  retry: false,
  meta: { persist: false },
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
};

export function useOperatingManual(query: string, offset: number, id: string | null) {
  const page = useQuery({
    ...privateQuery,
    queryKey: [...key, 'list', query, offset],
    queryFn: () => manualApi.list(query, offset),
  });
  const record = useQuery({
    ...privateQuery,
    queryKey: [...key, 'detail', id],
    enabled: !!id && id !== 'new',
    queryFn: () => manualApi.read(id!),
  });
  return { page, record };
}

export function useManualEditor() {
  const client = useQueryClient();
  const options = useQuery({
    ...privateQuery,
    queryKey: [...key, 'options'],
    queryFn: manualApi.options,
  });
  const save = useMutation({
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: manualApi.save,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [...key, 'list'] });
    },
  });
  return { options, save };
}
