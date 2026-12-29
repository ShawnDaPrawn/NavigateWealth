import { expect, it } from 'vitest';
import { fieldLabel } from '../fieldLabel';

it('is the name a field was given, or its kind in words, never the stored code', () => {
  expect(fieldLabel({ type: 'text', metadata: { label: 'ID number' } })).toBe('ID number');
  // The studio said "Auto_date Field" and "auto date".
  expect(fieldLabel({ type: 'auto_date', metadata: {} })).toBe('Date signed');
  expect(fieldLabel({ type: 'radio', metadata: { label: '' } })).toBe('Radio buttons');
  expect(fieldLabel({ type: 'signature', metadata: { label: 7 } })).toBe('Signature');
  expect(fieldLabel({ type: 'note' })).toBe('Note');
});

it('has a word for every kind of field', () => {
  const kinds = ['signature', 'initials', 'text', 'date', 'checkbox', 'attachment'];
  for (const type of [...kinds, 'auto_date', 'dropdown', 'radio', 'note']) {
    expect(fieldLabel({ type }), type).not.toBe('Field');
  }
});
