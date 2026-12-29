/** What the forms and letters on a page take from the client record. */
import { describe, expect, it } from 'vitest';
import type { FormBlock } from '../../../builder/types';
import { recordBoxes } from '../recordBoxes';

const block = (type: string, data: Record<string, unknown>) =>
  ({ id: type, type, data }) as unknown as FormBlock;
const grid = (fields: Array<{ label: string; key?: string }>) => block('field_grid', { fields });
const form = (...blocks: FormBlock[]) => ({ blocks });

describe('recordBoxes', () => {
  it('lists each record key once, named by the first question that asks for it', () => {
    expect(
      recordBoxes([
        form(
          grid([
            { label: 'First name', key: 'profile_first_name' },
            { label: 'Office landline (optional)' },
            { label: 'Your reference', key: 'yourReference' },
          ]),
        ),
        form(
          grid([
            { label: 'Client full name', key: 'profile_full_name' },
            { label: 'Name', key: 'profile_first_name' },
          ]),
        ),
        { blocks: undefined },
      ]),
    ).toEqual([
      { key: 'profile_first_name', label: 'First name' },
      { key: 'profile_full_name', label: 'Client full name' },
    ]);
  });

  it('finds the details in a section, a text, a clause, a table and the character boxes', () => {
    const boxes = recordBoxes([
      form(
        block('container', { blocks: [grid([{ label: 'Bank', key: 'profile_bank_name' }])] }),
        block('text', { content: '<p>Dear {{profile_first_name}} of {{ yourReference }}</p>' }),
        block('fine_print', { content: '{{profile_tax_number}}' }),
        block('smart_clause', { content: '{{&nbsp;profile_spouse_name&nbsp;}}' }),
        block('comb_input', { label: 'ID', key: 'client.idNumber' }),
        block('table', {
          rows: [
            {
              cells: [
                { type: 'field', value: 'address.physicalCity' },
                { type: 'static', value: 'At {{employment.employerName}}' },
                { type: 'static' },
              ],
            },
          ],
        }),
      ),
    ]);
    expect(boxes).toEqual([
      { key: 'profile_bank_name', label: 'Bank' },
      { key: 'profile_first_name', label: 'First Name' },
      { key: 'profile_tax_number', label: 'Tax Number' },
      { key: 'profile_spouse_name', label: 'Spouse Name' },
      { key: 'client.idNumber', label: 'ID' },
      { key: 'address.physicalCity', label: 'City' },
      { key: 'employment.employerName', label: 'Employer Name' },
    ]);
  });

  it('counts what the client summary, the address and the bank details fill by themselves', () => {
    const labels = recordBoxes([
      form(block('client_summary', {}), block('address_block', {}), block('bank_details', {})),
    ]).map((box) => box.label);
    expect(labels).toEqual([
      'Full name',
      'ID number',
      'Email',
      'Address',
      'Street address',
      'City',
      'Postal code',
      'Postal address',
      'Account holder',
      'Bank',
      'Account number',
      'Branch code',
      'Account type',
    ]);
  });

  it('counts the name and address on a letter that names no recipient of its own', () => {
    const letter = (letterMeta: object) => ({
      renderer: 'letter' as const,
      blocks: [],
      letterMeta,
    });
    const addressed = [
      { key: 'client.addressee', label: 'Name' },
      { key: 'client.addressLines', label: 'Address' },
    ];
    expect(recordBoxes([letter({})])).toEqual(addressed);
    // The builder starts a letter with one recipient's card, empty.
    expect(recordBoxes([letter({ recipients: [{ name: ' ' }] })])).toEqual(addressed);
    expect(recordBoxes([letter({ recipients: [{ company: 'Made-Up Bank' }] })])).toEqual([]);
    expect(
      recordBoxes([letter({ recipientName: 'Pat', subject: 'Review for {{profile_last_name}}' })]),
    ).toEqual([{ key: 'profile_last_name', label: 'Last Name' }]);
  });
});
