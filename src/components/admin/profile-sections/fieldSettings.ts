/**
 * Settings a product structure keeps on one field, chosen in the structure
 * editor (design PM-Structure) and read by the policy form and schedule.
 *
 * Stored as `settings` on the field in `config:schema:<category>`; the
 * server keeps a field's extra properties when a structure is saved. A field
 * saved before settings existed has none, and reads as every setting off.
 */
import { BENEFICIARY_TABLE_TYPE } from '@/shared/beneficiaries';
import { FUND_TABLE_TYPE } from '@/shared/funds/holdings';

/** Which heading a structure's beneficiaries go under on the policy. */
export type BeneficiaryHeadingKind = 'nominated' | 'direct';

export interface FieldSettings {
  /** Fund table: capture the units held in each fund and the unit price. */
  units?: boolean;
  /** Beneficiary table: capture each beneficiary's ID number. */
  idNumber?: boolean;
  /**
   * Beneficiary table: "Nominated beneficiaries" (the trustees decide, under
   * section 37C) or "Beneficiaries" (paid directly). Left out, the heading
   * follows the product category (`beneficiaryHeading`).
   */
  heading?: BeneficiaryHeadingKind;
}

/** A field's settings, read safely from whatever was stored. */
export function fieldSettings(field: object | undefined): FieldSettings {
  const raw = (field as { settings?: unknown } | undefined)?.settings;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const settings: FieldSettings = {};
  if (record.units === true) settings.units = true;
  if (record.idNumber === true) settings.idNumber = true;
  if (record.heading === 'nominated' || record.heading === 'direct') {
    settings.heading = record.heading;
  }
  return settings;
}

/**
 * The settings with one changed, keeping only what applies to the field's
 * type and only what is on, so an untouched field stores nothing.
 */
export function withSetting<K extends keyof FieldSettings>(
  field: { type: string; settings?: unknown },
  key: K,
  value: FieldSettings[K],
): FieldSettings | undefined {
  const next: FieldSettings = { ...fieldSettings(field), [key]: value };
  const kept: FieldSettings = {};
  if (field.type === FUND_TABLE_TYPE && next.units) kept.units = true;
  if (field.type === BENEFICIARY_TABLE_TYPE) {
    if (next.idNumber) kept.idNumber = true;
    if (next.heading) kept.heading = next.heading;
  }
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/** The heading the beneficiary fields of a structure ask for, if any does. */
export function headingKindOf(fields: readonly object[]): BeneficiaryHeadingKind | undefined {
  for (const field of fields) {
    const heading = fieldSettings(field).heading;
    if (heading) return heading;
  }
  return undefined;
}
