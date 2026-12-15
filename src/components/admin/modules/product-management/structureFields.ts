/**
 * Small helpers for the fields of a product structure, shared by the
 * structure editor and its tests.
 */
import { BENEFICIARY_TABLE_TYPE } from '@/shared/beneficiaries';
import { FUND_TABLE_TYPE } from '@/shared/funds/holdings';
import type { ProductField } from './types';

/** A new, empty field, added at the end of a structure. */
export function newField(): ProductField {
  return {
    id: Math.random().toString(36).slice(2, 11),
    name: '',
    type: 'text',
    required: false,
    options: [],
  };
}

/** A key's name in sentence case ("Fund Value" reads "Fund value"); acronyms stay. */
export function plainKeyName(name: string): string {
  return name
    .split(' ')
    .map((word, i) => (i > 0 && /^[A-Z][a-z]/.test(word) ? word.toLowerCase() : word))
    .join(' ');
}

/** Whether a field type says what it does in a panel under its row (Funds, Beneficiaries). */
export function hasFieldDetails(type: string): boolean {
  return type === FUND_TABLE_TYPE || type === BENEFICIARY_TABLE_TYPE;
}
