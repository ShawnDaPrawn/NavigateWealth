/**
 * A provider's wording for our fields (design PM-Provider, "<Provider>'s
 * wording"): for each field of a product's structure, the words the
 * provider's portal uses for it and the column its spreadsheet puts it in.
 *
 * Both live in the provider's mapping for that product
 * (`config:mapping:{providerId}:{categoryId}`, `GET/POST integrations/config`):
 * a field's binding holds `portalLabels`, which the portal agent looks for on
 * the page, and `columnName`, which a spreadsheet upload and the template
 * use. Blank handling, selector overrides and the upload switches stay in the
 * same record and are kept as they are when the wording is saved here.
 *
 * Nothing records where a single word was learned (a statement, a portal
 * run) yet: wording is set by hand, and the record keeps one date for the
 * whole mapping. So a row says "Set by hand" with that date, or that it uses
 * the field's own name.
 */
import {
  buildIntegrationBindingsForFields,
  buildLegacyFieldMappingFromBindings,
  normaliseIntegrationColumnName,
  normaliseIntegrationLabelList,
} from '@/shared/integrations/binding-utils';
import { arrivedText } from './providerPage';
import {
  DEFAULT_MAPPING_SETTINGS,
  type IntegrationConfig,
  type IntegrationFieldBinding,
  type ProductField,
} from './types';

export interface WordingRow {
  fieldId: string;
  /** Our field's name. */
  field: string;
  /** What the provider calls it on its portal; empty when nothing is set. */
  labels: string[];
  /** The spreadsheet column it is read from. */
  column: string;
  /** "Set by hand, 3 Dec 2026", or that the field's own name is used. */
  learnedFrom: string;
  /** The wording differs from the field's own name. */
  custom: boolean;
}

/** An adviser's edit of one row: the words, one phrase per line or comma, and the column. */
export interface WordingEdit {
  labels: string;
  column: string;
}

/**
 * Every field's binding, the saved one or a new one named after the field.
 * Bindings of fields the structure no longer has are kept at the end, so a
 * save here never drops them.
 */
function bindingsFor(fields: ProductField[], config: IntegrationConfig | null | undefined) {
  return buildIntegrationBindingsForFields(
    fields,
    config?.fieldBindings ?? [],
    config?.fieldMapping ?? {},
  ) as IntegrationFieldBinding[];
}

/** One row per field of the product's structure, in the structure's order. */
export function wordingRows(
  fields: ProductField[],
  config: IntegrationConfig | null | undefined,
  now = new Date(),
): WordingRow[] {
  const names = new Map(fields.map((field) => [field.id, field.name]));
  // An unsaved mapping comes back dated now and by 'system': not a date anyone set it.
  const saved =
    config?.updatedAt && config.updatedBy !== 'system' ? arrivedText(config.updatedAt, now) : null;
  return bindingsFor(fields, config)
    .filter((binding) => names.has(binding.targetFieldId))
    .map((binding) => {
      const field = names.get(binding.targetFieldId) ?? binding.targetFieldId;
      const labels = normaliseIntegrationLabelList(binding.portalLabels);
      const custom = labels.length > 0 || binding.columnName !== field;
      return {
        fieldId: binding.targetFieldId,
        field,
        labels,
        column: binding.columnName,
        custom,
        learnedFrom: !custom
          ? 'Uses our field name'
          : saved && saved !== '–'
            ? `Set by hand, ${saved}`
            : 'Set by hand',
      };
    });
}

/**
 * The mapping to save once the wording is edited: every binding keeps what it
 * had (blank handling, selector, type), only the words and column of the
 * edited fields change. A blank column falls back to the field's own name, as
 * a new mapping does.
 */
export function withWording(
  fields: ProductField[],
  config: IntegrationConfig | null | undefined,
  edits: Record<string, WordingEdit>,
): IntegrationConfig {
  const fieldBindings = bindingsFor(fields, config).map((binding) => {
    const edit = edits[binding.targetFieldId];
    if (!edit) return binding;
    return {
      ...binding,
      portalLabels: normaliseIntegrationLabelList(edit.labels),
      columnName:
        normaliseIntegrationColumnName(edit.column) ||
        binding.targetFieldName ||
        binding.targetFieldId,
    };
  });
  return {
    fieldBindings,
    fieldMapping: buildLegacyFieldMappingFromBindings(fieldBindings),
    settings: config?.settings ?? DEFAULT_MAPPING_SETTINGS,
  };
}

/** Columns more than one field is read from: an upload could not tell those fields apart. */
export function duplicateColumns(config: IntegrationConfig): string[] {
  const counts = new Map<string, { column: string; count: number }>();
  for (const binding of config.fieldBindings ?? []) {
    const key = binding.columnName.trim().toLowerCase();
    const entry = counts.get(key) ?? { column: binding.columnName.trim(), count: 0 };
    counts.set(key, { ...entry, count: entry.count + 1 });
  }
  return [...counts.values()].filter((entry) => entry.count > 1).map((entry) => entry.column);
}
