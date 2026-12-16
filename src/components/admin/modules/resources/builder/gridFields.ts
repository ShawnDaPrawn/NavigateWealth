/**
 * The questions of a details grid, as the editor changes them.
 *
 * A field's answer is saved under its key. A field with no key falls back to
 * `field_<block>_<position>` (see InteractiveFormRenderer), so moving or
 * removing a field would move its answer to another question. `pinKeys` gives
 * every field without a key the key it has now, before any move or removal.
 */
import { ALL_PRODUCT_KEYS } from '@/shared/product-keys';
import type { FieldGridItem } from './types';

/** Keys that fill from the client record. */
export const RECORD_KEYS: ReadonlySet<string> = new Set(ALL_PRODUCT_KEYS.map((key) => key.id));

export const isRecordKey = (key: string | undefined) => !!key && RECORD_KEYS.has(key);

/** "Source of Wealth (if applicable)" -> "sourceOfWealthIfApplicable". */
export function keyFromLabel(label: string): string {
  const words = label
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
  const key = words
    .map((word, i) => (i === 0 ? word : word[0].toUpperCase() + word.slice(1)))
    .join('')
    .slice(0, 40);
  if (!key) return '';
  return /^[0-9]/.test(key) ? `q${key}` : key;
}

/** `base`, or `base2`, `base3` and so on when `base` is taken. */
export function uniqueKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}${n}`)) n += 1;
  return `${base}${n}`;
}

/** Letters, digits and underscores only, as a key is typed. */
export const cleanKey = (value: string) => value.replace(/[^A-Za-z0-9_]/g, '');

/**
 * Every field keeps the answer it has now: a field without a key gets its
 * fallback key. `except` lists positions to leave alone: questions added in
 * the editor that have no answers yet and will take their key from the label.
 */
export function pinKeys(
  fields: FieldGridItem[],
  blockId: string,
  except: ReadonlySet<number> = new Set(),
): FieldGridItem[] {
  return fields.map((field, i) =>
    field.key?.trim() || except.has(i) ? field : { ...field, key: `field_${blockId}_${i}` },
  );
}

/** A key for a field that has none, from its label and unique within the grid. */
export function keyForLabel(fields: FieldGridItem[], index: number): string | undefined {
  const base = keyFromLabel(fields[index]?.label ?? '');
  if (!base) return undefined;
  const taken = new Set(
    fields.flatMap((field, i) => (i !== index && field.key ? [field.key] : [])),
  );
  return uniqueKey(base, taken);
}

export function moveField(fields: FieldGridItem[], from: number, to: number): FieldGridItem[] {
  if (to < 0 || to >= fields.length || from === to) return fields;
  const next = [...fields];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
