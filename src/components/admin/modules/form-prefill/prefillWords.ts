/**
 * What the prefill review says about a match, in the adviser's words: a field
 * by its label, an amount as an amount, and only what this form asks for as
 * missing from the client's profile.
 */
import type {
  FormPrefillId,
  PrefillMatch,
  PrefillResolveResponse,
} from '../../../../shared/form-prefill/types';
import {
  getFormFieldMappings,
  PREFILL_PROFILE_HINTS,
} from '../../../../shared/form-prefill/form-field-registry';
import { formatDay, formatRand } from '../../../../shared/formatting/format';

/** One of our own forms, or none for the fields of an uploaded PDF. */
type FormId = FormPrefillId | undefined;

/** What the review window shows: the answer for a form, or for a PDF. */
export type PrefillReviewResult = Omit<PrefillResolveResponse, 'formId'> & { formId?: FormId };

const mappingsOf = (formId: FormId) => (formId ? getFormFieldMappings(formId) : []);
const mappingOf = (formId: FormId, field: string) =>
  mappingsOf(formId).find((mapping) => mapping.formField === field);

/** The label of a field of the form, for a field that found nothing. */
export function fieldLabel(formId: FormId, field: string): string {
  return mappingOf(formId, field)?.label ?? field;
}

/** A value as the adviser would write it. In a PDF it is printed as it is stored. */
export function valueInWords(formId: FormId, match: PrefillMatch, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value);
  if (!formId) return text;
  if (mappingOf(formId, match.formField)?.amount && Number.isFinite(Number(text))) {
    return formatRand(Number(text));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return formatDay(text);
  // A stored code: "self-employed", "married_in_community".
  if (/^[a-z]+([_-][a-z]+)*$/.test(text)) {
    return text[0].toUpperCase() + text.slice(1).replaceAll('_', ' ');
  }
  return text;
}

/** What to fill in on the client's profile, of the things this form asks for. */
export function missingFromProfile({ formId, matches }: PrefillReviewResult): string[] {
  const found = new Set(matches.map((match) => match.canonicalKey));
  const missing = mappingsOf(formId)
    .filter(({ canonicalKey }) => !found.has(canonicalKey))
    .flatMap(({ canonicalKey }) => PREFILL_PROFILE_HINTS[canonicalKey] ?? []);
  return [...new Set(missing)];
}
