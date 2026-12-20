/**
 * The packs on the forms page: named sets of forms, built and uploaded, that
 * open together, fill from one client and download as one PDF ("New business
 * Allan Gray" is the compliance forms and the Allan Gray application).
 *
 * The list is replaced in place when a pack is made, changed or deleted, so the forms
 * page shows the change without reading the packs again. The server keeps no
 * more packs than one read lists; should a read still stop short, `truncated`
 * says so and the forms page shows it.
 */
import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formPacksApi, type FormPack } from '../api';
import { resourceKeys } from './queryKeys';

type PackList = { packs: FormPack[]; truncated: boolean };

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

  /** Puts the pack the server returned in the list, in its place by name. */
  const keep = useCallback(
    (pack: FormPack) => {
      queryClient.setQueryData<PackList>(resourceKeys.formPacks(), (old) => ({
        truncated: old?.truncated ?? false,
        packs: [...(old?.packs ?? []).filter((p) => p.id !== pack.id), pack].sort(byName),
      }));
      return pack;
    },
    [queryClient],
  );

  /** Keeps the forms, in their order, under a name; refused if another pack has it. */
  const create = useCallback(
    async (name: string, formIds: string[]) => keep(await formPacksApi.create(name, formIds)),
    [keep],
  );

  /** Renames the pack and sets its forms; refused if another pack has the name. */
  const update = useCallback(
    async (id: string, name: string, formIds: string[]) =>
      keep(await formPacksApi.update(id, name, formIds)),
    [keep],
  );

  const remove = useCallback(
    async (id: string) => {
      await formPacksApi.remove(id);
      queryClient.setQueryData<PackList>(
        resourceKeys.formPacks(),
        (old) => old && { ...old, packs: old.packs.filter((pack) => pack.id !== id) },
      );
    },
    [queryClient],
  );

  return {
    packs: query.data?.packs ?? [],
    truncated: query.data?.truncated ?? false,
    loading: query.isLoading,
    error: query.error
      ? query.error instanceof Error
        ? query.error.message
        : 'The packs could not load'
      : null,
    refresh,
    create,
    update,
    remove,
  };
}
