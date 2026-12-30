/**
 * What the forms and letters chosen here take from a client's record, so that
 * the page can say which of it was filled in (`FillSummary`).
 */
import { detailsNamedIn } from '@/shared/forms/blockDetails';
import { ALL_PRODUCT_KEYS } from '@/shared/product-keys';
import type { FormBlock } from '../../builder/types';
import type { FormDefinition } from '../../types';
import { ADDRESSEE, ADDRESS_LINES, namedRecipients } from '../../templates/letterFor';
import { OTHER_NAMES } from './clientRecord';

/** One detail that the forms take from the client record. */
export interface RecordBox {
  key: string;
  label: string;
}

/** What a block shows of the client by itself, with no key to choose. */
const BY_THEMSELVES: Record<string, RecordBox[]> = {
  client_summary: [
    { key: 'client.name', label: 'Full name' },
    { key: 'client.idNumber', label: 'ID number' },
    { key: 'client.email', label: 'Email' },
    { key: 'client.address', label: 'Address' },
  ],
  address_block: [
    { key: 'address.physicalLine1', label: 'Street address' },
    { key: 'address.physicalCity', label: 'City' },
    { key: 'address.physicalCode', label: 'Postal code' },
    { key: 'address.postal', label: 'Postal address' },
  ],
  bank_details: [
    { key: 'banking.accountHolderName', label: 'Account holder' },
    { key: 'banking.bankName', label: 'Bank' },
    { key: 'banking.accountNumber', label: 'Account number' },
    { key: 'banking.branchCode', label: 'Branch code' },
    { key: 'banking.accountType', label: 'Account type' },
  ],
};

const ADDRESSED_TO: RecordBox[] = [
  { key: ADDRESSEE, label: 'Name' },
  { key: ADDRESS_LINES, label: 'Address' },
];

const NAMES = new Map<string, string>([
  ...ALL_PRODUCT_KEYS.map((key): [string, string] => [key.id, key.name]),
  ...[...Object.values(BY_THEMSELVES).flat(), ...ADDRESSED_TO].map(
    ({ key, label }): [string, string] => [key, label],
  ),
  ['client.phone', 'Phone number'],
]);

/** What a detail of the record is called, or undefined for the key of a form's own question. */
const nameOf = (key: string) => NAMES.get(key) ?? NAMES.get(OTHER_NAMES[key]);

const listOf = <T>(value: unknown): T[] => (Array.isArray(value) ? value : []);

interface Asked {
  key?: string;
  label?: string;
}

/** The details one block asks for, whether or not they come from the record. */
function askedIn(block: FormBlock): Asked[] {
  const data = (block.data ?? {}) as Record<string, unknown>;
  switch (block.type) {
    case 'container':
      return listOf<FormBlock>(data.blocks).flatMap(askedIn);
    case 'comb_input':
      return [data as Asked];
    case 'text':
    case 'fine_print':
    case 'smart_clause':
      return detailsNamedIn(data.content).map((key) => ({ key }));
    case 'table':
      return listOf<{ cells?: unknown }>(data.rows)
        .flatMap((row) => listOf<{ type?: string; value?: string }>(row.cells))
        .flatMap(({ type, value }) =>
          type === 'field' ? [{ key: value }] : detailsNamedIn(value).map((key) => ({ key })),
        );
    default:
      return BY_THEMSELVES[block.type] ?? listOf<Asked>(data.fields);
  }
}

/** Every detail these forms take from the record, once, named by the first question for it. */
export function recordBoxes(
  forms: Array<Partial<Pick<FormDefinition, 'blocks' | 'letterMeta' | 'renderer'>>>,
): RecordBox[] {
  const boxes = new Map<string, string>();
  for (const { blocks, letterMeta = {}, renderer } of forms) {
    const toTheClient = renderer === 'letter' && namedRecipients(letterMeta).length === 0;
    const lines = [letterMeta.subject, letterMeta.reference].flatMap(detailsNamedIn);
    for (const { key = '', label } of [
      ...(toTheClient ? ADDRESSED_TO : []),
      ...lines.map((key): Asked => ({ key })),
      ...listOf<FormBlock>(blocks).flatMap(askedIn),
    ]) {
      const name = nameOf(key);
      if (name && !boxes.has(key)) boxes.set(key, label?.trim() || name);
    }
  }
  return [...boxes].map(([key, label]) => ({ key, label }));
}
