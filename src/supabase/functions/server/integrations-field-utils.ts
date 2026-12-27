/**
 * Integration field / schema / value utilities (Phase 5 decomposition).
 * =====================================================================
 *
 * Extracted verbatim from integrations.ts. Schema lookup + policy-number
 * resolution + field-value coercion + portal-meaning resolution, plus the tiny
 * value/date predicates (isBlank/valuesDiffer/isValidDate). Shared by the
 * spreadsheet-sync routes and the portal extraction path, so it lives in a
 * common module both import from (vs a circular import back into
 * integrations.ts). Behaviour-preserving move.
 */
import * as kv from './kv_store.tsx';
import { DEFAULT_SCHEMAS } from './default-schemas.ts';
import { isTemplateMetadataColumn } from './integrations-spreadsheet.ts';
import { parseDay, parseFigure } from './integrations-import-values.ts';
import { normaliseColumnName } from './integrations-config-utils.ts';
import { BENEFICIARY_TABLE_TYPE, parseBeneficiaries } from '../../../shared/beneficiaries.ts';
import {
  FUND_TABLE_TYPE,
  isFundHoldings,
  parseFundHoldings,
} from '../../../shared/funds/holdings.ts';
import type { SchemaField, KvSchema, KvPolicy } from './integrations-types.ts';
import type { IntegrationFieldBinding, IntegrationSyncRow } from './integrations-core-types.ts';

export function isBlank(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  if (isFundHoldings(value)) return value.holdings.length === 0;
  return value === undefined || value === null || String(value).trim() === '';
}

/** A value as text for comparing: lists and objects by their content. */
function comparable(value: unknown): string {
  if (value !== null && typeof value === 'object') return JSON.stringify(value);
  return String(value ?? '').trim();
}

export function valuesDiffer(oldValue: unknown, newValue: unknown): boolean {
  return comparable(oldValue) !== comparable(newValue);
}

/**
 * Whether the policy was changed after this row was read, to something else
 * than the row proposes. The row then goes back for review with the figure now
 * on the policy: what was approved was a change from a figure that has since
 * been corrected, or that another row of the same file has replaced.
 */
export function holdIfOvertaken(row: IntegrationSyncRow, policy: KvPolicy): boolean {
  const locked = new Set(policy.lockedFields || []);
  const overtaken = row.diffs.filter((diff) => {
    const current = policy.data?.[diff.fieldId];
    return (
      !locked.has(diff.fieldId) &&
      valuesDiffer(current, diff.oldValue) &&
      valuesDiffer(current, diff.newValue)
    );
  });
  if (overtaken.length === 0) return false;

  for (const diff of overtaken) diff.oldValue = policy.data?.[diff.fieldId];
  row.publishStatus = 'pending';
  row.autoPublishEligible = false;
  const names = overtaken.map((diff) => diff.fieldName).join(', ');
  row.warnings = [
    ...row.warnings,
    `${names} changed on the policy after this was read. Check the figures, then try again.`,
  ];
  return true;
}

export function findPolicyNumberField(fields: SchemaField[]): SchemaField | undefined {
  return fields.find((field) => {
    const name = (field.name || '').toLowerCase();
    return (
      name.includes('policy number') || name.includes('policy no') || name.includes('reference')
    );
  });
}

export async function getSchemaForCategory(categoryId: string): Promise<KvSchema> {
  const configured = (await kv.get(`config:schema:${categoryId}`)) as KvSchema | null;
  const fallback = DEFAULT_SCHEMAS[categoryId] as KvSchema | undefined;
  return configured || fallback || { categoryId, fields: [] };
}

export async function getPolicyNumberForPolicy(
  policy: KvPolicy,
  fallbackFields: SchemaField[],
  schemaCache = new Map<string, KvSchema>(),
): Promise<string> {
  const candidateFieldIds = new Set<string>();
  const fallbackPolicyNumberField = findPolicyNumberField(fallbackFields);
  if (fallbackPolicyNumberField?.id) candidateFieldIds.add(fallbackPolicyNumberField.id);

  if (!schemaCache.has(policy.categoryId)) {
    schemaCache.set(policy.categoryId, await getSchemaForCategory(policy.categoryId));
  }
  const policySchema = schemaCache.get(policy.categoryId);
  const policyCategoryNumberField = findPolicyNumberField(policySchema?.fields || []);
  if (policyCategoryNumberField?.id) candidateFieldIds.add(policyCategoryNumberField.id);

  // Policy-number fields of the retired "Retirement Planning" and "Investments"
  // parent schemas. Policies staged through them may hold their number only there.
  candidateFieldIds.add('ret_1');
  candidateFieldIds.add('inv_1');

  ['policyNumber', 'policy_number', 'policyNo', 'policy_no', 'reference'].forEach((fieldId) =>
    candidateFieldIds.add(fieldId),
  );

  for (const fieldId of candidateFieldIds) {
    const value = String(policy.data?.[fieldId] ?? '').trim();
    if (value) return value;
  }

  return '';
}

export function coerceFieldValue(
  field: SchemaField,
  value: unknown,
): { value: unknown; error?: string } {
  if (isBlank(value)) return { value: '' };

  const fieldType = (field.type || 'text').toLowerCase();
  const raw = typeof value === 'string' ? value.trim() : value;

  if (['number', 'currency', 'percentage'].includes(fieldType)) {
    const parsed = parseFigure(raw, fieldType === 'percentage');
    if (Number.isNaN(parsed)) {
      return { value, error: `${field.name} must be a valid ${fieldType}` };
    }
    return { value: parsed };
  }

  if (fieldType === 'boolean') {
    const normalised = String(raw).toLowerCase();
    if (['true', 'yes', 'y', '1'].includes(normalised)) return { value: true };
    if (['false', 'no', 'n', '0'].includes(normalised)) return { value: false };
    return { value, error: `${field.name} must be yes or no` };
  }

  if (fieldType === 'date') {
    const day = parseDay(raw);
    if (!day) return { value, error: `${field.name} must be a valid date, such as 2026-03-31` };
    return { value: day };
  }

  if (fieldType === BENEFICIARY_TABLE_TYPE) {
    // Rows, a JSON string of them, or "Name, relationship, 60%" lines. Text
    // that does not read as rows is kept as written.
    const { rows, text } = parseBeneficiaries(raw);
    return { value: rows.length > 0 ? rows : text };
  }

  if (fieldType === FUND_TABLE_TYPE) {
    // The object the form saves, or its JSON from an exported spreadsheet.
    // Funds are never read from free text: a name alone cannot be matched to
    // the fund library safely.
    const parsed = parseFundHoldings(raw);
    if (parsed.holdings.length > 0) return { value: parsed };
    return {
      value,
      error: `${field.name} could not be read: leave the exported value as it is, or change the funds on the policy`,
    };
  }

  if (fieldType === 'dropdown' && Array.isArray(field.options) && field.options.length > 0) {
    const simplifiedRaw = normaliseDropdownValue(raw);
    const notAnOption = {
      value,
      error: `${field.name} must be one of: ${field.options.join(', ')}`,
    };
    // "-" or "Fund" normalise to "" because punctuation is stripped and the
    // word "fund" is removed. `includes("")` is true for every option, so the
    // first option would be written. Refuse instead of guessing.
    if (!simplifiedRaw) return notAnOption;

    const normalised = field.options.map((candidate) => ({
      candidate,
      simplified: normaliseDropdownValue(candidate),
    }));
    // An exact option wins before any partial one. Checking partials first in
    // option order stored "50%" as 0% and "25%" as 5% on Medical Aid's LJP,
    // because "50" contains "0" and "25" contains "5".
    const exact = normalised.find((option) => option.simplified === simplifiedRaw);
    if (exact) return { value: exact.candidate };

    // A unique partial match still resolves ("Group Life Cover" → Group Life).
    // Two matches do not: "Life" is both Single Life and Joint Life, and taking
    // the first option would rewrite a joint annuity as a single one.
    const partial = normalised.filter(
      (option) =>
        option.simplified.length > 0 &&
        (simplifiedRaw.includes(option.simplified) || option.simplified.includes(simplifiedRaw)),
    );
    if (partial.length === 1) return { value: partial[0].candidate };

    // Of several partial matches, one that matches on whole words is still
    // unambiguous: "LJP 25%" holds 25 as a word and 5 only inside it.
    const wholeWord = partial.filter(
      (option) =>
        containsWords(simplifiedRaw, option.simplified) ||
        containsWords(option.simplified, simplifiedRaw),
    );
    if (wholeWord.length === 1) return { value: wholeWord[0].candidate };
    return notAnOption;
  }

  return { value: raw };
}

/** Whether normalised `text` holds `words` as whole words (both are space-separated). */
function containsWords(text: string, words: string): boolean {
  return ` ${text} `.includes(` ${words} `);
}

export function normaliseDropdownValue(value: unknown): string {
  return normaliseColumnName(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bfund\b/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalisePortalColumnMeaning(value: unknown): string {
  const normalised = normaliseColumnName(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!normalised) return '';
  if (
    /(policy\s*(number|no)|account\s*(number|no)|investment\s*(number|no)|reference)/.test(
      normalised,
    )
  )
    return 'policy number';
  if (
    /(date\s*of\s*inception|inception\s*date|start\s*date|investment\s*start\s*date)/.test(
      normalised,
    )
  )
    return 'date of inception';
  if (
    /(product\s*type|product\s*name|investment\s*type|retirement\s*annuity\s*fund|pension\s*fund|provident\s*fund|preservation\s*fund|living\s*annuity)/.test(
      normalised,
    )
  )
    return 'product type';
  if (
    !/(maturity|estimated|projected|guaranteed|premium|contribution)/.test(normalised) &&
    /(current\s*value|total\s*value|fund\s*value|market\s*value|closing\s*balance|policy\s*value|account\s*value|retirement.*value|\bvalue\b)/.test(
      normalised,
    )
  )
    return 'current value';
  if (
    /(est\s*maturity\s*value|estimated\s*maturity\s*value|projected\s*maturity\s*value)/.test(
      normalised,
    )
  )
    return 'est maturity value';
  if (/(maturity\s*date|retirement\s*date)/.test(normalised)) return 'maturity date';
  if (/(premium|contribution|monthly\s*contribution)/.test(normalised)) return 'premium';

  return normalised;
}

export function getFieldPortalMeaning(
  field: SchemaField,
  binding?: IntegrationFieldBinding,
  sourceHeader?: string,
): string {
  const keyId = normalisePortalColumnMeaning((field as { keyId?: string }).keyId);
  if (keyId.includes('value') && !keyId.includes('maturity')) return 'current value';
  if (keyId.includes('fund type') || keyId.includes('product type')) return 'product type';
  if (keyId.includes('date of inception')) return 'date of inception';
  if (keyId.includes('maturity date')) return 'maturity date';
  if (keyId.includes('maturity value')) return 'est maturity value';
  if (keyId.includes('premium') || keyId.includes('contribution')) return 'premium';

  return normalisePortalColumnMeaning(binding?.targetFieldName || field.name || sourceHeader);
}

export function resolveRawPortalValue(params: {
  rawData: Record<string, unknown>;
  sourceHeader: string;
  field: SchemaField;
  binding?: IntegrationFieldBinding;
  source?: 'spreadsheet' | 'portal';
}): { key: string; value: unknown } {
  if (Object.prototype.hasOwnProperty.call(params.rawData, params.sourceHeader)) {
    return { key: params.sourceHeader, value: params.rawData[params.sourceHeader] };
  }

  const normalisedSourceHeader = normaliseColumnName(params.sourceHeader);
  const exactNormalisedMatch = Object.entries(params.rawData).find(
    ([key]) => normaliseColumnName(key) === normalisedSourceHeader,
  );
  if (exactNormalisedMatch) {
    return { key: exactNormalisedMatch[0], value: exactNormalisedMatch[1] };
  }

  if (params.source !== 'portal') {
    return { key: params.sourceHeader, value: undefined };
  }

  const targetMeaning = getFieldPortalMeaning(params.field, params.binding, params.sourceHeader);
  if (!targetMeaning) {
    return { key: params.sourceHeader, value: undefined };
  }

  const semanticMatch = Object.entries(params.rawData).find(
    ([key, value]) =>
      !isTemplateMetadataColumn(key) &&
      !isBlank(value) &&
      normalisePortalColumnMeaning(key) === targetMeaning,
  );

  return semanticMatch
    ? { key: semanticMatch[0], value: semanticMatch[1] }
    : { key: params.sourceHeader, value: undefined };
}
export function isValidDate(dateString: string): boolean {
  const date = new Date(dateString);
  return !isNaN(date.getTime());
}
