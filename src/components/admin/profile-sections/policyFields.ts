/**
 * How a policy's schedule reads the fields of its product structure: which
 * field is the policy number, the inception date, the headline premium, the
 * beneficiaries or a note, and how a benefit is paid. The structure is edited
 * in Product Management, so fields are recognised by key and by name.
 */
import type { PolicyRecord, SchemaField } from './PolicyTable';
import { formatPolicyDate } from './policyDate';
import { BENEFICIARY_TABLE_TYPE, hasBeneficiaries } from '@/shared/beneficiaries';
import { FUND_TABLE_TYPE, hasFundHoldings } from '@/shared/funds/holdings';

export const fieldLabel = (field: SchemaField) => field.label || field.name || field.id;
export const keyOf = (field: SchemaField) => String(field.keyId ?? '');

/**
 * Whether a field holds something worth a line. A benefit the policy does not
 * have is stored as empty or 0, and neither is shown.
 */
export function hasFieldValue(field: SchemaField, value: unknown): boolean {
  if (value === null || value === undefined || value === '' || value === false) return false;
  if (field.type === BENEFICIARY_TABLE_TYPE) return hasBeneficiaries(value);
  if (field.type === FUND_TABLE_TYPE) return hasFundHoldings(value);
  if (Array.isArray(value)) return value.length > 0;
  if (field.type === 'currency') {
    const amount = Number(value);
    // Not a number: show what was captured instead of hiding it.
    return Number.isNaN(amount) || amount !== 0;
  }
  return true;
}

export const isPolicyNumberField = (field: SchemaField) =>
  /policy_?number/i.test(keyOf(field)) ||
  /^policy\s*(number|no\.?|#)$/i.test(fieldLabel(field).trim());

export const isInceptionField = (field: SchemaField) =>
  field.type === 'date_inception' ||
  /incept/i.test(keyOf(field)) ||
  /incept|commencement/i.test(fieldLabel(field));

export const isFundField = (field: SchemaField) => field.type === FUND_TABLE_TYPE;

export const isBeneficiaryField = (field: SchemaField) =>
  field.type === BENEFICIARY_TABLE_TYPE || /beneficiar/i.test(fieldLabel(field));

export const isNoteField = (field: SchemaField) =>
  field.type === 'long_text' && !isBeneficiaryField(field);

/** The amount a policy is known by at a glance: what it costs each month. */
export const isHeadlineField = (field: SchemaField) =>
  field.type === 'currency' &&
  /^(monthly\s+)?(premium|contribution)s?$/i.test(fieldLabel(field).trim());

export const isWaitingPeriodField = (field: SchemaField) => /waiting/i.test(fieldLabel(field));

/** Income benefits pay monthly; every other benefit is a lump sum. */
export const isIncomeBenefit = (field: SchemaField) =>
  /\bicb\b|income/i.test(fieldLabel(field)) || /income/i.test(keyOf(field));

/**
 * An amount whose label says nothing about the benefit ("Cover Amount", "Sum
 * Assured"), so how it pays out depends on the policy's benefit type.
 */
export const isGenericCoverField = (field: SchemaField) =>
  /^(cover|sum assured|benefit)( amount)?$/i.test(fieldLabel(field).trim());

export const isBenefitTypeField = (field: SchemaField) =>
  /^(benefit|cover) type$|^type of (benefit|cover)$/i.test(fieldLabel(field).trim());

/** "1 - Month" as captured from the dropdown, read as "1 month". */
export function plainPeriod(value: string): string {
  return value
    .replace(/\s*-\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const SOURCE_LABEL: Record<string, string> = {
  portal: 'Provider portal',
  document: 'Policy document',
  portfolio_table: 'Portfolio table',
  statement: 'Statement',
};

/** Where this policy's values last came from, and when, in a few words. */
export function describeLastUpdate(policy: PolicyRecord): string {
  const history = (policy as Record<string, unknown>).integrationSyncHistory as
    Array<{ publishedAt?: string; source?: string }> | undefined;
  const latest = Array.isArray(history) && history.length > 0 ? history[history.length - 1] : null;
  const when = latest?.publishedAt ? new Date(latest.publishedAt) : null;
  if (latest && when && !Number.isNaN(when.getTime())) {
    const source = SOURCE_LABEL[latest.source ?? ''] ?? 'Spreadsheet';
    return `${source}, ${formatPolicyDate(when)}`;
  }
  const extraction = (policy as Record<string, unknown>).extraction as
    { status?: string } | undefined;
  if (extraction?.status === 'completed') return 'Read from the policy document';
  return 'Entered by hand';
}
