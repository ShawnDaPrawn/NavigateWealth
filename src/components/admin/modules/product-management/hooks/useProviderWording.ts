/**
 * useProviderWording — a provider page's wording for one product: the
 * product's structure (the same cached query the structure editor reads) and
 * the provider's mapping for it (the same query the Integrations tab reads),
 * and saving edited wording back into that mapping.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { integrationsKeys } from '../../../../../utils/queryKeys';
import { productManagementApi } from '../api';
import { withWording, wordingRows, type WordingEdit } from '../providerWording';
import type { ProductCategoryId } from '../types';
import { productKeys } from './queryKeys';
import { loadProductSchema } from './useProductSchema';

export function useProviderWording(providerId: string, categoryId: string) {
  const queryClient = useQueryClient();
  const schema = useQuery({
    queryKey: productKeys.schema(categoryId as ProductCategoryId),
    queryFn: () => loadProductSchema(categoryId as ProductCategoryId),
    enabled: !!categoryId,
    staleTime: 5 * 60 * 1000,
  });
  const config = useQuery({
    queryKey: integrationsKeys.config(providerId, categoryId),
    queryFn: () => productManagementApi.fetchIntegrationConfig(providerId, categoryId),
    enabled: !!categoryId,
  });
  const fields = schema.data?.fields ?? [];

  const save = useMutation({
    mutationFn: (edits: Record<string, WordingEdit>) =>
      productManagementApi.saveIntegrationConfig(
        providerId,
        categoryId,
        withWording(fields, config.data, edits),
      ),
    onSuccess: () => {
      toast.success('Wording saved');
      void queryClient.invalidateQueries({
        queryKey: integrationsKeys.config(providerId, categoryId),
      });
    },
    onError: (error: Error) => toast.error(`The wording could not be saved: ${error.message}`),
  });

  return {
    rows: schema.data && config.data ? wordingRows(fields, config.data) : null,
    fields,
    config: config.data,
    loading: schema.isLoading || config.isLoading,
    failed: schema.isError || config.isError,
    save: save.mutateAsync,
    saving: save.isPending,
  };
}
