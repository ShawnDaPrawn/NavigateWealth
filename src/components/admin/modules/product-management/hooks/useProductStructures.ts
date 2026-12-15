/**
 * useProductStructures — the Products list: every structure with its field
 * count, the providers that offer it, when it was last saved and what it
 * still needs. One batch read of the structures and the providers list.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { productManagementApi } from '../api';
import { DEFAULT_SCHEMAS } from '../defaults';
import {
  RETIRING_STRUCTURES,
  STRUCTURE_GROUPS,
  savedLabel,
  structureToAdd,
} from '../productStructures';
import type { ProductCategoryId } from '../types';
import { productKeys } from './queryKeys';
import { useProviders } from './useProviders';

export interface StructureRow {
  id: ProductCategoryId;
  name: string;
  fieldCount: number;
  providerCount: number;
  /** "Saved 28 Sep 2026", or '' when it has never been saved. */
  saved: string;
  /** "Funds to add", or ''. */
  toAdd: string;
  /** Why the structure is going, for one being retired. */
  retiring?: string;
}

export function useProductStructures() {
  const structures = useQuery({
    queryKey: productKeys.structures(),
    queryFn: () => productManagementApi.fetchAllSchemas(),
    staleTime: 5 * 60 * 1000,
  });
  const {
    providers,
    isLoading: providersLoading,
    error: providersError,
    fetchProviders,
  } = useProviders();

  const groups = useMemo(() => {
    const stored = structures.data ?? {};
    return STRUCTURE_GROUPS.map(({ group, rows }) => ({
      group,
      rows: rows.map(({ id, name }): StructureRow => {
        const fields =
          stored[id]?.fields ?? DEFAULT_SCHEMAS.find((s) => s.categoryId === id)?.fields ?? [];
        return {
          id,
          name,
          fieldCount: fields.length,
          providerCount: providers.filter((p) => p.categoryIds.includes(id)).length,
          saved: savedLabel(stored[id]?.updatedAt),
          toAdd: structureToAdd(id, fields),
          retiring: RETIRING_STRUCTURES[id],
        };
      }),
    }));
  }, [structures.data, providers]);

  return {
    groups,
    isLoading: structures.isLoading || providersLoading,
    // A failed providers read is a failed list, not "no providers": both load
    // again on retry.
    error: (structures.error ?? providersError) as Error | null,
    refetch: () => Promise.all([structures.refetch(), fetchProviders()]),
  };
}
