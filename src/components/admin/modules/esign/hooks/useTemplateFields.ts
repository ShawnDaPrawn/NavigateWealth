import { useRef } from 'react';
import type { EsignEnvelope, EsignField } from '../types';
import { buildTemplateFieldsForEnvelope } from '../wizardDerivations';

type Store = (envelopeId: string, fields: EsignField[]) => Promise<boolean>;

/**
 * Places a template's fields on the envelope that was just made from it.
 *
 * The server can refuse to store them. That answer was ignored: "Save as
 * draft" announced a saved draft that opened without a single field, and the
 * studio showed fields as saved that were not.
 *
 * @param store Saves fields; false when they were refused.
 * @param show Puts the envelope with its fields on the screen.
 */
export function useTemplateFields(store: Store, show: (envelope: EsignEnvelope) => void) {
  /** Placed, and not stored yet. */
  const waiting = useRef<{ envelopeId: string; fields: EsignField[] } | null>(null);

  const saveFields: Store = async (envelopeId, fields) => {
    const stored = await store(envelopeId, fields);
    if (stored) waiting.current = null;
    return stored;
  };

  /** Store fields that the server refused before. Throws when it refuses again. */
  const storeWaitingFields = async (envelopeId: string): Promise<void> => {
    if (waiting.current?.envelopeId !== envelopeId) return;
    if (!(await saveFields(envelopeId, waiting.current.fields))) {
      throw new Error("The template's fields could not be saved. Please try again.");
    }
  };

  const placeTemplateFields = async (
    params: Parameters<typeof buildTemplateFieldsForEnvelope>[0],
  ): Promise<EsignField[]> => {
    const fields = buildTemplateFieldsForEnvelope(params);
    if (fields.length === 0) return fields;
    waiting.current = { envelopeId: params.envelope.id, fields };
    show({ ...params.envelope, fields });
    await storeWaitingFields(params.envelope.id);
    return fields;
  };

  return { saveFields, placeTemplateFields, storeWaitingFields };
}
