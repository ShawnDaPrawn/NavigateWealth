/**
 * What a risk policy is for.
 *
 * Most cover on a client is personal: it pays the client's own beneficiaries.
 * Some is business assurance (key person, buy and sell, contingent liability)
 * and pays a business, a partner or a creditor instead. The two are read
 * apart, because business cover is not there for the client's family (owner,
 * 2026-12-12).
 *
 * The purpose is an ordinary schema field, a dropdown, found by its key so the
 * firm can rename it or change its options in Product Management. A policy
 * with no purpose, or the purpose "Personal", is personal cover; any other
 * purpose is business cover.
 */

/** The product key of the field that holds a risk policy's purpose. */
export const RISK_POLICY_PURPOSE_KEY = 'risk_policy_purpose';

/** The purposes offered on a new installation; the first is the personal one. */
export const RISK_POLICY_PURPOSES = [
  'Personal',
  'Key person',
  'Buy and sell',
  'Contingent liability',
  'Other business cover',
] as const;

/** The purpose as captured, trimmed, or '' when the policy has none. */
export function purposeLabel(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Whether a captured purpose marks the policy as business cover. */
export function isBusinessPurpose(value: unknown): boolean {
  const purpose = purposeLabel(value);
  return purpose !== '' && purpose.toLowerCase() !== 'personal';
}

/**
 * Whether a schema field holds the purpose: found by its key, or by its name
 * when a firm added the field by hand without linking the key.
 */
export function isPurposeField(field: { keyId?: unknown; name?: string; label?: string }): boolean {
  if (field.keyId === RISK_POLICY_PURPOSE_KEY) return true;
  return /^(policy )?purpose$/i.test(String(field.label || field.name || '').trim());
}

/** Whether a risk policy is business cover, by its purpose field. */
export function isBusinessCover(
  policy: { data?: Record<string, unknown> | null },
  fields: readonly { id: string; keyId?: unknown; name?: string; label?: string }[],
): boolean {
  const purposeField = fields.find((field) => isPurposeField(field));
  if (!purposeField) return false;
  const data = policy.data || {};
  // A policy captured under the default field id is read the same way the
  // schedule reads it: by its key.
  const value = data[purposeField.id] ?? data.rp_purpose ?? data[RISK_POLICY_PURPOSE_KEY];
  return isBusinessPurpose(value);
}
