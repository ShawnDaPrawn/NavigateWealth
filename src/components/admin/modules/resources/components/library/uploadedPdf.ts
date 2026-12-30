/**
 * An uploaded form's PDF as it is shown and downloaded: blank, or filled on
 * the server from the boxes linked to a client's record, with the details that
 * client's record does not hold.
 *
 * The form's own page and several forms opened together read it through the
 * same cache keys, so a form is fetched once for both.
 */
import { useQuery } from '@tanstack/react-query';
import {
  fillFormTemplate,
  getFormTemplateFile,
  previewTemplatePrefill,
} from '../../../../../../services/form-prefill-api';
import { TEMPLATE_MAPPING_OPTIONS } from '../../../../../../shared/form-prefill/template-field-mapping';
import type { FormTemplateRecord } from '../../../../../../shared/form-prefill/types';
import { resourceKeys } from '../../hooks/queryKeys';
import type { FormDefinition } from '../../types';
import type { PickedClient } from './clientRecord';

export const fromBase64 = (base64: string) =>
  Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));

const detailLabel = new Map(
  TEMPLATE_MAPPING_OPTIONS.map((option) => [option.canonicalKey, option.label]),
);

/** An uploaded form's PDF, blank or filled for `client` when it has boxes linked. */
export function useUploadedPdf(form: FormDefinition, client: PickedClient | null) {
  const template = form.upload as FormTemplateRecord;
  // The links change the filled copy; only a new upload changes the PDF itself.
  const version = template.updatedAt || template.createdAt;
  const fileVersion = template.createdAt || version;
  const linked = template.fields.filter((field) => field.canonicalKey);
  const filling = !!client && linked.length > 0;

  const blank = useQuery({
    queryKey: resourceKeys.uploadedFormFile(template.id, fileVersion),
    queryFn: async () => fromBase64((await getFormTemplateFile(template.id)).base64Content),
    staleTime: Infinity,
  });

  // The filled copy holds the client's details: kept only briefly.
  const filled = useQuery({
    queryKey: resourceKeys.uploadedFormFill(template.id, version, client?.id ?? ''),
    queryFn: async () => {
      const clientId = client?.id ?? '';
      const [result, preview] = await Promise.all([
        fillFormTemplate(template.id, clientId),
        previewTemplatePrefill(template.id, clientId),
      ]);
      return { bytes: fromBase64(result.filledBase64), filled: result.filledFields, preview };
    },
    enabled: filling,
    staleTime: 60 * 1000,
    gcTime: 60 * 1000,
  });

  const query = filling ? filled : blank;
  const result = filling ? filled.data : undefined;
  /** The details behind some of the linked boxes, by the names the studio links them by. */
  const detailsOf = (chosen: (name: string) => boolean) => [
    ...new Set(
      linked
        .filter((field) => result && chosen(field.name))
        .map((field) => detailLabel.get(field.canonicalKey ?? '') ?? field.label),
    ),
  ];
  const lacks = (name: string) => !!result?.preview.unmatchedFormFields.includes(name);

  return {
    template,
    version,
    linked,
    filling,
    /** The query whose bytes are shown: the filled copy when filling, else the blank. */
    query,
    bytes: filling ? filled.data?.bytes : blank.data,
    /** How many linked boxes the client's record filled, once filled. */
    filledCount: result?.filled.length,
    /** The details the client's record does not hold. */
    missing: detailsOf(lacks),
    /** Those it holds and the box did not take: too long for it, or none of its choices. */
    refused: detailsOf((name) => !lacks(name) && !result?.filled.includes(name)),
  };
}
