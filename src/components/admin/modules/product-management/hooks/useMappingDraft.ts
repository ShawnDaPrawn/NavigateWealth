/**
 * The mapping an adviser edits for one provider and product: the saved one
 * from the server, with their edits on top until those are saved. The app
 * refetches when its window gets the focus back, and after every save, so an
 * answer from the server never replaces edits it has not stored.
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { buildIntegrationBindingsForFields } from '@/shared/integrations/binding-utils';
import { integrationsKeys } from '../../../../../utils/queryKeys';
import { productManagementApi } from '../api';
import {
  DEFAULT_MAPPING_SETTINGS,
  type IntegrationFieldBinding,
  type IntegrationMappingConfig,
  type ProductField,
} from '../types';

export function useMappingDraft(
  providerId: string | null,
  categoryId: string,
  categoryFields: ProductField[],
) {
  const [bindings, setBindings] = useState<IntegrationFieldBinding[]>([]);
  const [settings, setSettings] =
    useState<Required<IntegrationMappingConfig>>(DEFAULT_MAPPING_SETTINGS);
  // How many edits were made, and how many of them the server has. Each mapping
  // has its own counts: a save can end after another mapping was opened.
  const edits = useRef({ made: 0, stored: 0 });

  const chosen = !!providerId && !!categoryId;
  // Which mapping `bindings` and `settings` hold. The server's answer is copied
  // into them just after the page is drawn with it and with the product's
  // fields, so until then they are still empty, or the previous provider's.
  const mappingKey = `${providerId}/${categoryId}`;
  const [heldKey, setHeldKey] = useState<string | null>(null);
  const hasFields = categoryFields.length > 0;
  const {
    data: saved,
    isPending,
    error,
    refetch,
  } = useQuery({
    queryKey: integrationsKeys.config(providerId, categoryId),
    enabled: chosen,
    queryFn: () => productManagementApi.fetchIntegrationConfig(providerId!, categoryId),
  });

  // Another provider or product starts from its own mapping.
  useEffect(() => {
    edits.current = { made: 0, stored: 0 };
    setBindings([]);
    setSettings(DEFAULT_MAPPING_SETTINGS);
  }, [providerId, categoryId]);

  useEffect(() => {
    if (!saved) return;
    if (hasFields) setHeldKey(mappingKey);
    if (edits.current.made !== edits.current.stored) return;
    setBindings(
      buildIntegrationBindingsForFields(
        categoryFields,
        saved.fieldBindings || [],
        saved.fieldMapping || {},
      ) as IntegrationFieldBinding[],
    );
    setSettings({
      autoMap: !!saved.settings?.autoMap,
      ignoreUnmatched: !!saved.settings?.ignoreUnmatched,
      strictMode: !!saved.settings?.strictMode,
      autoPublish: !!saved.settings?.autoPublish,
    });
  }, [categoryFields, hasFields, mappingKey, saved]);

  const updateBinding = (targetFieldId: string, patch: Partial<IntegrationFieldBinding>) => {
    edits.current.made += 1;
    setBindings((current) =>
      current.some((binding) => binding.targetFieldId === targetFieldId)
        ? current.map((binding) =>
            binding.targetFieldId === targetFieldId
              ? { ...binding, ...patch, targetFieldId }
              : binding,
          )
        : [
            ...current,
            {
              targetFieldId,
              targetFieldName: targetFieldId,
              columnName: '',
              blankBehavior: 'ignore',
              ...patch,
            },
          ],
    );
  };

  const updateSetting = (key: keyof IntegrationMappingConfig, value: boolean) => {
    edits.current.made += 1;
    setSettings((current) => ({ ...current, [key]: value }));
  };

  /** Call as a save is sent; call what it returns once the server has it. */
  const beginSave = () => {
    const counts = edits.current;
    const sent = counts.made;
    return () => {
      counts.stored = sent;
    };
  };

  return {
    bindings,
    settings,
    updateBinding,
    updateSetting,
    beginSave,
    /** Also while the load waits for the connection or the window: `isLoading` is false then. */
    isLoading: chosen && (isPending || (!!saved && hasFields && heldKey !== mappingKey)),
    /** Set only when there is no mapping to show; a failed refetch keeps the last one. */
    loadError: saved ? null : (error as Error | null),
    refetch,
  };
}
