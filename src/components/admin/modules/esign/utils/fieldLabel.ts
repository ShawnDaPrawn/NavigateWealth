import { FIELD_TYPE_LABELS } from '../constants';
import type { EsignField } from '../types';

/**
 * What a placed field is called: the name it was given when it was placed
 * ("ID number"), or else its kind ("Date signed", never the stored code).
 */
export function fieldLabel({ type, metadata }: Pick<EsignField, 'type' | 'metadata'>): string {
  const given = (metadata as { label?: unknown } | undefined)?.label;
  return typeof given === 'string' && given ? given : (FIELD_TYPE_LABELS[type] ?? 'Field');
}
