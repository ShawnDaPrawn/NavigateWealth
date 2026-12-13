/**
 * Beneficiary rows through the integration paths: a portal or spreadsheet
 * value is read into rows, a changed list is seen as changed, and the
 * spreadsheet export writes a line that reads back as the same rows.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);

import { coerceFieldValue, isBlank, valuesDiffer } from '../integrations-field-utils.ts';
import { serialiseTemplateCellValue } from '../integrations-spreadsheet.ts';
import type { SchemaField } from '../integrations-types.ts';

const field = { id: 'benes', name: 'Beneficiaries', type: 'beneficiary_table' } as SchemaField;
const rows = [
  { name: 'Thandi Mokoena', relationship: 'Spouse', share: 60 },
  { name: 'Sipho Mokoena', relationship: 'Son', share: 40 },
];

describe('beneficiary rows in integrations', () => {
  it('reads rows, their JSON and "Name, relationship, share" text into rows', () => {
    expect(coerceFieldValue(field, rows)).toEqual({ value: rows });
    expect(coerceFieldValue(field, JSON.stringify(rows))).toEqual({ value: rows });
    expect(coerceFieldValue(field, 'Thandi Mokoena, Spouse, 60%; Sipho Mokoena, Son, 40%')).toEqual(
      { value: rows },
    );
  });

  it('keeps text it cannot read as rows, without an error', () => {
    expect(coerceFieldValue(field, 'As per the will')).toEqual({ value: 'As per the will' });
  });

  it('treats an empty list as blank', () => {
    expect(isBlank([])).toBe(true);
    expect(isBlank(rows)).toBe(false);
    expect(coerceFieldValue(field, [])).toEqual({ value: '' });
  });

  it('sees a changed list as changed, and an unchanged one as unchanged', () => {
    expect(valuesDiffer(rows, [rows[0], { ...rows[1], share: 30 }])).toBe(true);
    expect(
      valuesDiffer(
        rows,
        rows.map((row) => ({ ...row })),
      ),
    ).toBe(false);
    // Scalars compare as before.
    expect(valuesDiffer(5, '5')).toBe(false);
    expect(valuesDiffer(' a ', 'a')).toBe(false);
  });

  it('exports rows as a line that reads back as the same rows', () => {
    const cell = serialiseTemplateCellValue(rows);
    expect(cell).toBe('Thandi Mokoena, Spouse, 60%; Sipho Mokoena, Son, 40%');
    expect(coerceFieldValue(field, cell)).toEqual({ value: rows });
    // Rows the text cannot carry back exactly export as JSON, so an unchanged
    // spreadsheet never rewrites them.
    for (const awkward of [
      [{ name: 'Mokoena, Thandi', relationship: 'Spouse', share: 100 }],
      [{ name: 'Thandi Mokoena', relationship: 'Spouse', share: null }],
      [{ name: 'A; B', relationship: '', share: 50 }],
      [{ name: '', relationship: 'Spouse', share: 100 }],
    ]) {
      const exported = serialiseTemplateCellValue(awkward);
      expect(coerceFieldValue(field, exported)).toEqual({ value: awkward });
    }
    // Other objects still export as JSON.
    expect(serialiseTemplateCellValue({ a: 1 })).toBe('{"a":1}');
  });
});
