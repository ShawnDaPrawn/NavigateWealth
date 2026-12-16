import { describe, expect, it } from 'vitest';
import {
  cleanKey,
  isRecordKey,
  keyForLabel,
  keyFromLabel,
  moveField,
  pinKeys,
  uniqueKey,
} from '../gridFields';

describe('keyFromLabel', () => {
  it('makes a key from the whole label', () => {
    expect(keyFromLabel('Occupation')).toBe('occupation');
    expect(keyFromLabel('Full Legal Name *')).toBe('fullLegalName');
    expect(keyFromLabel('Source of Wealth (if applicable)')).toBe('sourceOfWealthIfApplicable');
    expect(keyFromLabel('Employer / Business Name')).toBe('employerBusinessName');
  });

  it('drops accents and starts with a letter', () => {
    expect(keyFromLabel('Café owner')).toBe('cafeOwner');
    expect(keyFromLabel('2nd contact number')).toBe('q2ndContactNumber');
  });

  it('gives nothing for a label with no letters or digits', () => {
    expect(keyFromLabel('')).toBe('');
    expect(keyFromLabel(' - ')).toBe('');
  });
});

describe('uniqueKey and keyForLabel', () => {
  it('numbers a key that is taken', () => {
    expect(uniqueKey('date', new Set())).toBe('date');
    expect(uniqueKey('date', new Set(['date', 'date2']))).toBe('date3');
  });

  it('keeps a new key unique within the grid, ignoring the field itself', () => {
    const fields = [
      { label: 'Date', key: 'date' },
      { label: 'Date', key: 'date' },
    ];
    expect(keyForLabel(fields, 1)).toBe('date2');
    expect(keyForLabel([{ label: 'Date', key: 'date' }], 0)).toBe('date');
    expect(keyForLabel([{ label: '' }], 0)).toBeUndefined();
  });
});

describe('pinKeys and moveField', () => {
  it('gives a field without a key the key its answer is saved under now', () => {
    expect(
      pinKeys([{ label: 'A' }, { label: 'B', key: 'b' }, { label: 'C', key: ' ' }], 'g1'),
    ).toEqual([
      { label: 'A', key: 'field_g1_0' },
      { label: 'B', key: 'b' },
      { label: 'C', key: 'field_g1_2' },
    ]);
  });

  it('leaves alone a new question that will take its key from its label', () => {
    expect(pinKeys([{ label: 'A' }, { label: '' }], 'g1', new Set([1]))).toEqual([
      { label: 'A', key: 'field_g1_0' },
      { label: '' },
    ]);
  });

  it('moves a field and ignores a move past either end', () => {
    const fields = [{ label: 'A' }, { label: 'B' }, { label: 'C' }];
    expect(moveField(fields, 2, 0).map((f) => f.label)).toEqual(['C', 'A', 'B']);
    expect(moveField(fields, 0, -1)).toBe(fields);
    expect(moveField(fields, 2, 3)).toBe(fields);
  });
});

it('cleans a typed key and knows a client-record key', () => {
  expect(cleanKey('my key-1!')).toBe('mykey1');
  expect(isRecordKey('profile_first_name')).toBe(true);
  expect(isRecordKey('legalName')).toBe(false);
  expect(isRecordKey(undefined)).toBe(false);
});
