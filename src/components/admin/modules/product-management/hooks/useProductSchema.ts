/**
 * useProductSchema — React Query hook for product schema management.
 *
 * The initial schema fetch uses React Query; local field edits remain
 * in useState (legitimate UI state per §11.1).
 *
 * Guidelines §6  — Server state via React Query.
 * Guidelines §11.1 — Local UI state for form editing.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, useCallback, useEffect } from 'react';
import { toast } from 'sonner';
import { productManagementApi } from '../api';
import { ProductCategoryId, ProductField, SaveSchemaRequest } from '../types';
import { DEFAULT_SCHEMAS } from '../defaults';
import { productKeys } from './queryKeys';
import { invalidatePolicySchemas } from '../../../../../shared/api/clientPolicies';

/**
 * A product's saved structure, or its built-in default when none is saved.
 * A failed load throws (the screen shows an error); only "nothing saved yet"
 * falls back to the default. Shared by every reader of `productKeys.schema`,
 * so they cache the same thing.
 */
export async function loadProductSchema(
  selectedCategory: ProductCategoryId | '',
): Promise<{ fields: ProductField[] } | null> {
  if (!selectedCategory) return null;
  const schema = await productManagementApi.fetchSchema(selectedCategory);
  if (schema && schema.fields) return schema;
  const defaultSchema = DEFAULT_SCHEMAS.find((s) => s.categoryId === selectedCategory);
  return defaultSchema ? { fields: [...defaultSchema.fields] } : { fields: [] };
}

export function useProductSchema(selectedCategory: ProductCategoryId | '') {
  const queryClient = useQueryClient();

  // Server state: the persisted schema
  const {
    data: serverSchema,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: productKeys.schema(selectedCategory),
    queryFn: () => loadProductSchema(selectedCategory),
    enabled: !!selectedCategory,
    staleTime: 5 * 60 * 1000,
  });

  // Local UI state: editable fields and dirty tracking
  const [currentFields, setCurrentFields] = useState<ProductField[]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Sync server → local whenever the query data changes
  useEffect(() => {
    if (serverSchema?.fields) {
      setCurrentFields(serverSchema.fields);
      setHasUnsavedChanges(false);
    } else if (!selectedCategory) {
      setCurrentFields([]);
      setHasUnsavedChanges(false);
    }
  }, [serverSchema, selectedCategory]);

  const saveSchema = useCallback(async () => {
    if (!selectedCategory) return false;

    const toastId = toast.loading('Saving structure...');
    try {
      const payload: SaveSchemaRequest = {
        categoryId: selectedCategory,
        fields: currentFields,
      };
      await productManagementApi.saveSchema(payload);
      await queryClient.invalidateQueries({ queryKey: productKeys.schema(selectedCategory) });
      // The client Overview and Policies tabs read every schema from one
      // cached batch query; a changed column must reach them too.
      void invalidatePolicySchemas(queryClient);
      void queryClient.invalidateQueries({ queryKey: productKeys.structures() });
      setHasUnsavedChanges(false);
      toast.success('Product structure saved', { id: toastId });
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save changes';
      toast.error(msg, { id: toastId });
      return false;
    }
  }, [selectedCategory, currentFields, queryClient]);

  const updateFields = useCallback((newFields: ProductField[]) => {
    setCurrentFields(newFields);
    setHasUnsavedChanges(true);
  }, []);

  const reloadSchema = useCallback(async () => {
    if (selectedCategory) {
      await queryClient.invalidateQueries({ queryKey: productKeys.schema(selectedCategory) });
      // The client Overview and Policies tabs read every schema from one
      // cached batch query; a changed column must reach them too.
      void invalidatePolicySchemas(queryClient);
    }
  }, [selectedCategory, queryClient]);

  return {
    currentFields,
    isLoading,
    error: error as Error | null,
    refetch,
    hasUnsavedChanges,
    saveSchema,
    updateFields,
    reloadSchema,
  };
}
