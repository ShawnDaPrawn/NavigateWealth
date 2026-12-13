/**
 * Fund rows through the integration paths: the saved object and its JSON
 * (an exported spreadsheet read back) are kept, an empty list is blank, and
 * free text is refused rather than guessed into funds.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);

import { coerceFieldValue, isBlank, valuesDiffer } from '../integrations-field-utils.ts';
import { serialiseTemplateCellValue } from '../integrations-spreadsheet.ts';
import type { SchemaField } from '../integrations-types.ts';

const field = { id: 'funds', name: 'Funds', type: 'fund_table' } as SchemaField;
const funds = {
  asAt: '2026-11-30',
  holdings: [{ fundId: 'f1', name: 'Allan Gray Balanced Fund', value: 618450, contribution: 100 }],
};

describe('fund rows in integrations', () => {
  it('keeps the saved object, and reads back what the spreadsheet export writes', () => {
    expect(coerceFieldValue(field, funds)).toEqual({ value: funds });
    const cell = serialiseTemplateCellValue(funds);
    expect(typeof cell).toBe('string');
    expect(coerceFieldValue(field, cell)).toEqual({ value: funds });
  });

  it('treats an empty list as blank', () => {
    expect(isBlank({ asAt: null, holdings: [] })).toBe(true);
    expect(isBlank(funds)).toBe(false);
    expect(coerceFieldValue(field, { asAt: null, holdings: [] })).toEqual({ value: '' });
  });

  it('refuses free text instead of guessing funds from it', () => {
    const result = coerceFieldValue(field, 'Allan Gray Balanced Fund');
    expect(result.value).toBe('Allan Gray Balanced Fund');
    expect(result.error).toMatch(/Funds could not be read/);
  });

  it('sees a changed value as changed', () => {
    const moved = { ...funds, holdings: [{ ...funds.holdings[0], value: 620000 }] };
    expect(valuesDiffer(funds, moved)).toBe(true);
    expect(valuesDiffer(funds, JSON.parse(JSON.stringify(funds)))).toBe(false);
  });
});
