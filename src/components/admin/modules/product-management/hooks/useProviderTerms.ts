/**
 * useProviderTerms — the benefit names a provider uses in its documents
 * (`GET/POST /integrations/provider-terminology`), for its page. Saving sends
 * the edited benefit names and keeps the stored product names. Model in
 * `providerTerms.ts`.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { integrationsKeys } from '../../../../../utils/queryKeys';
import { productManagementApi } from '../api';
import { termRows, termsToSave } from '../providerTerms';

export function useProviderTerms(providerId: string, providerName: string) {
  const queryClient = useQueryClient();
  const terms = useQuery({
    queryKey: integrationsKeys.providerTerms(providerId),
    queryFn: () => productManagementApi.fetchProviderTerms(providerId),
  });

  const save = useMutation({
    mutationFn: (benefitMappings: Record<string, string>) =>
      productManagementApi.saveProviderTerms(
        termsToSave(providerId, providerName, terms.data, benefitMappings),
      ),
    onSuccess: () => {
      toast.success('Benefit names saved');
      void queryClient.invalidateQueries({ queryKey: integrationsKeys.providerTerms(providerId) });
    },
    onError: (error: Error) =>
      toast.error(`The benefit names could not be saved: ${error.message}`),
  });

  return {
    mappings: terms.data?.benefitMappings ?? {},
    rows: terms.isSuccess ? termRows(terms.data?.benefitMappings) : null,
    updatedAt: terms.data?.updatedAt ?? null,
    loading: terms.isLoading,
    failed: terms.isError,
    save: save.mutateAsync,
    saving: save.isPending,
  };
}
