/**
 * The PDFs uploaded to the forms page, as forms the page lists beside the
 * built ones: an Allan Gray or Discovery application kept exactly as the
 * provider made it.
 *
 * They are the form templates of Resources › Tools › Form Mapping Studio
 * (GET /form-templates). Their boxes are linked to the client record on their
 * own page here, or in the studio.
 */
import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  FormTemplateField,
  FormTemplateRecord,
} from '../../../../../shared/form-prefill/types';
import {
  deleteFormTemplate,
  listFormTemplates,
  updateFormTemplate,
  updateTemplateMappings,
  uploadFormTemplate,
} from '../../../../../services/form-prefill-api';
import type { FormDefinition } from '../types';
import { resourceKeys } from './queryKeys';

/** An uploaded form, as a row of the forms page. */
export function uploadedToForm(template: FormTemplateRecord): FormDefinition {
  return {
    id: template.id,
    name: template.name,
    category: 'Uploaded',
    description: template.description ?? '',
    version: '1.0',
    lastUpdated: '',
    updatedAt: template.updatedAt || template.createdAt,
    downloads: 0,
    size: '',
    isPopular: false,
    fields: [],
    clientTypes: ['Universal'],
    renderer: 'uploaded',
    status: template.archived ? 'archived' : 'published',
    upload: template,
  };
}

export function useUploadedForms() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: resourceKeys.uploadedForms(),
    queryFn: async () => (await listFormTemplates()).map(uploadedToForm),
    staleTime: 5 * 60 * 1000,
  });

  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: resourceKeys.uploadedForms() }),
    [queryClient],
  );

  /** Uploads a PDF; the server finds its boxes and links the ones it recognises. */
  const upload = useCallback(
    async (file: File, name: string) => {
      const created = await uploadFormTemplate(file, name);
      await refresh();
      return created;
    },
    [refresh],
  );

  const setArchived = useCallback(
    async (id: string, archived: boolean) => {
      await updateFormTemplate(id, { archived });
      await refresh();
    },
    [refresh],
  );

  /**
   * Saves which detail of the client record fills each box. The form in the
   * list is replaced at once, so its page counts the boxes linked and fills
   * them without reading the list again.
   */
  const link = useCallback(
    async (id: string, fields: FormTemplateField[]) => {
      const updated = await updateTemplateMappings(id, fields);
      queryClient.setQueryData<FormDefinition[]>(resourceKeys.uploadedForms(), (old) =>
        old?.map((form) => (form.id === id ? uploadedToForm(updated) : form)),
      );
      return updated;
    },
    [queryClient],
  );

  const remove = useCallback(
    async (id: string) => {
      await deleteFormTemplate(id);
      await refresh();
    },
    [refresh],
  );

  return {
    forms: query.data ?? [],
    loading: query.isLoading,
    error: query.error
      ? query.error instanceof Error
        ? query.error.message
        : 'The uploaded forms could not load'
      : null,
    refresh,
    upload,
    setArchived,
    link,
    remove,
  };
}
