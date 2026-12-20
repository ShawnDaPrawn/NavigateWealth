/**
 * The packs on the forms page: named sets of forms, built and uploaded, that
 * open together, fill from one client and download as one PDF ("New business
 * Allan Gray" is the compliance forms and the Allan Gray application).
 *
 * The list is replaced in place when a pack is made or deleted, so the forms
 * page shows the change without reading the packs again.
 */
import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formPacksApi, type FormPack } from '../api';
import { resourceKeys } from './queryKeys';

const byName = (a: FormPack, b: FormPack) =>
  a.name.localeCompare(b.name, 'en-ZA', { sensitivity: 'base' });

export function useFormPacks() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: resourceKeys.formPacks(),
    queryFn: formPacksApi.list,
    staleTime: 5 * 60 * 1000,
  });

  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: resourceKeys.formPacks() }),
    [queryClient],
  );

  /** Keeps the forms, in their order, under a name; refused if another pack has it. */
  const create = useCallback(
    async (name: string, formIds: string[]) => {
      const pack = await formPacksApi.create(name, formIds);
      queryClient.setQueryData<FormPack[]>(resourceKeys.formPacks(), (old) =>
        [...(old ?? []).filter((p) => p.id !== pack.id), pack].sort(byName),
      );
      return pack;
    },
    [queryClient],
  );

  const remove = useCallback(
    async (id: string) => {
      await formPacksApi.remove(id);
      queryClient.setQueryData<FormPack[]>(resourceKeys.formPacks(), (old) =>
        old?.filter((pack) => pack.id !== id),
      );
    },
    [queryClient],
  );

  return {
    packs: query.data ?? [],
    loading: query.isLoading,
    error: query.error
      ? query.error instanceof Error
        ? query.error.message
        : 'The packs could not load'
      : null,
    refresh,
    create,
    remove,
  };
}
