/**
 * Model for the policy form dialog: the subtab→category mapping, the
 * provider/field shapes, and the pure helpers that normalise stored policy
 * data onto a product schema. No React, no API calls.
 */
import { DEFAULT_SCHEMAS } from './default-schemas';
import { carryRetiredEmployeeBenefits } from './retiredEmployeeBenefits';
import {
  BENEFICIARY_TABLE_TYPE,
  isBeneficiaryList,
  parseBeneficiaries,
  type BeneficiaryRow,
} from '@/shared/beneficiaries';
import {
  FUND_TABLE_TYPE,
  isFundHoldings,
  parseFundHoldings,
  type FundHoldings,
} from '@/shared/funds/holdings';

// Map subtab IDs to Product Category IDs
export const SUBTAB_TO_CATEGORY: Record<string, string> = {
  'risk-planning': 'risk_planning',
  'medical-aid': 'medical_aid',
  retirement: 'retirement_planning',
  investments: 'investments',
  'employee-benefits': 'employee_benefits',
  'tax-planning': 'tax_planning',
  'estate-planning': 'estate_planning',
};

export interface Provider {
  id: string;
  name: string;
  description: string;
  categoryIds: string[];
  logoUrl?: string;
}

export interface ProductField {
  id: string;
  name: string;
  type: string;
  required: boolean;
  options?: string[];
  keyId?: string;
  /** What the structure chose for this field (`fieldSettings`). */
  settings?: unknown;
}

/** What one input of the policy form can hold. */
export type PolicyFieldValue = string | number | boolean | BeneficiaryRow[] | FundHoldings;

export function findFieldByKeyIds(
  structure: ProductField[],
  keyIds: string[],
): ProductField | undefined {
  for (const keyId of keyIds) {
    const found = structure.find((f) => f.keyId === keyId);
    if (found) return found;
  }
  return undefined;
}

// Field ids of the retired parent "Retirement Planning", "Investments" and
// "Employee Benefits" schemas. All are now only headings, but policies captured under them still
// carry these ids, so keep mapping them onto their keys to carry the values
// across.
const RETIRED_PARENT_FIELD_KEY_IDS: Array<[string, string]> = [
  ['ret_2', 'retirement_fund_type'],
  ['ret_3', 'retirement_fund_value'],
  ['ret_6', 'retirement_monthly_contribution'],
  ['inv_2', 'invest_product_type'],
  ['inv_3', 'invest_current_value'],
  ['inv_4', 'invest_maturity_value'],
  ['inv_5', 'invest_maturity_date'],
  ['inv_6', 'invest_monthly_contribution'],
  ['inv_8', 'invest_assumptions_growth'],
  ['inv_9', 'invest_assumptions_escalation'],
];

// Fields with no product key (policy numbers, and every field of the general
// Employee Benefits schema), which the keyId map above cannot carry. Pair each
// retired parent id with the child field that replaced it.
const RETIRED_PARENT_FIELD_ID_ALIASES: Array<[string, string]> = [
  ['ret_1', 'ret_pre_1'],
  ['inv_1', 'inv_vol_1'],
];

export const DEFAULT_FIELD_KEY_IDS = new Map<string, string>(RETIRED_PARENT_FIELD_KEY_IDS);
for (const schema of Object.values(DEFAULT_SCHEMAS)) {
  for (const field of schema.fields) {
    if (field.keyId) {
      DEFAULT_FIELD_KEY_IDS.set(field.id, field.keyId);
    }
  }
}

export function hasPolicyValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  if (isBeneficiaryList(value)) return parseBeneficiaries(value).rows.length > 0;
  if (isFundHoldings(value)) return parseFundHoldings(value).holdings.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/**
 * Beneficiary rows as they are saved: rows left blank in the form are dropped,
 * and a share typed as "60%" is stored as 60. Text an older entry holds is
 * kept until rows replace it.
 */
export function cleanBeneficiaryValues(
  data: Record<string, unknown>,
  structure: ReadonlyArray<{ id: string; type?: string }>,
): Record<string, unknown> {
  const cleaned = { ...data };
  for (const field of structure) {
    if (field.type !== BENEFICIARY_TABLE_TYPE || !(field.id in cleaned)) continue;
    const { rows, text } = parseBeneficiaries(cleaned[field.id]);
    cleaned[field.id] = rows.length > 0 ? rows : text;
  }
  return cleaned;
}

/**
 * Fund rows as they are saved: blank rows dropped, and nothing at all when no
 * fund is left, so an emptied list does not count as a value.
 */
export function cleanFundValues(
  data: Record<string, unknown>,
  structure: ReadonlyArray<{ id: string; type?: string }>,
): Record<string, unknown> {
  const cleaned = { ...data };
  for (const field of structure) {
    if (field.type !== FUND_TABLE_TYPE || !(field.id in cleaned)) continue;
    const parsed = parseFundHoldings(cleaned[field.id]);
    cleaned[field.id] = parsed.holdings.length > 0 ? parsed : '';
  }
  return cleaned;
}

export function normalizePolicyDataForStructure(
  data: Record<string, unknown>,
  structure: ReadonlyArray<{
    id: string;
    keyId?: string;
    name?: string;
    options?: readonly string[];
  }>,
  fallbackData: Record<string, unknown> = {},
): Record<string, unknown> {
  // General Employee Benefits values go to the product's fields by meaning.
  const normalized = carryRetiredEmployeeBenefits({ ...fallbackData, ...data }, structure);
  const structureIds = new Set(structure.map((field) => field.id));

  for (const [sourceFieldId, targetFieldId] of RETIRED_PARENT_FIELD_ID_ALIASES) {
    if (!structureIds.has(targetFieldId) || hasPolicyValue(normalized[targetFieldId])) continue;
    if (hasPolicyValue(normalized[sourceFieldId])) {
      normalized[targetFieldId] = normalized[sourceFieldId];
    }
  }

  for (const field of structure) {
    if (!field.keyId || hasPolicyValue(normalized[field.id])) continue;

    for (const [sourceFieldId, sourceValue] of Object.entries(normalized)) {
      if (
        sourceFieldId !== field.id &&
        DEFAULT_FIELD_KEY_IDS.get(sourceFieldId) === field.keyId &&
        hasPolicyValue(sourceValue)
      ) {
        normalized[field.id] = sourceValue;
        break;
      }
    }
  }

  return normalized;
}

export function getApplyableExtractedFields(
  fields: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => hasPolicyValue(value)));
}

/** The form's values as they are saved: on the product's fields, rows cleaned. */
export function preparePolicyDataForSave(
  formData: Record<string, unknown>,
  structure: ReadonlyArray<{
    id: string;
    keyId?: string;
    type?: string;
    name?: string;
    options?: readonly string[];
  }>,
  storedData?: unknown,
): Record<string, unknown> {
  const fallback = (storedData as Record<string, unknown> | undefined) || {};
  return cleanFundValues(
    cleanBeneficiaryValues(
      normalizePolicyDataForStructure(formData, structure, fallback),
      structure,
    ),
    structure,
  );
}

/** The fields whose value is not what the form was opened with. */
export function changedPolicyFields(opened: unknown, saved: Record<string, unknown>): string[] {
  const before = (opened as Record<string, unknown> | undefined) || {};
  return [...new Set([...Object.keys(before), ...Object.keys(saved)])].filter(
    (id) => JSON.stringify(before[id]) !== JSON.stringify(saved[id]),
  );
}
