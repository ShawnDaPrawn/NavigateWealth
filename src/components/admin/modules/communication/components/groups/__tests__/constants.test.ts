import { describe, expect, it } from 'vitest';
import {
  MARITAL_STATUS_OPTIONS,
  EMPLOYMENT_STATUS_OPTIONS,
  GENDER_OPTIONS,
  COUNTRY_OPTIONS,
  OCCUPATION_OPTIONS,
} from '../constants';

describe('communication/groups constants', () => {
  it('offers every answer that a client can give, in the words of the forms', () => {
    expect(MARITAL_STATUS_OPTIONS).toEqual([
      'Single',
      'Married',
      'Divorced',
      'Widowed',
      'Life Partner',
    ]);
    expect(EMPLOYMENT_STATUS_OPTIONS).toContain('Contract Worker');
    // A record never says "Other" here, so the rule would find nobody.
    expect([...COUNTRY_OPTIONS, ...OCCUPATION_OPTIONS]).not.toContain('Other');
  });

  it('MARITAL_STATUS_OPTIONS is a non-empty array', () => {
    expect(MARITAL_STATUS_OPTIONS.length).toBeGreaterThan(0);
    expect(MARITAL_STATUS_OPTIONS).toContain('Single');
    expect(MARITAL_STATUS_OPTIONS).toContain('Married');
  });

  it('EMPLOYMENT_STATUS_OPTIONS has employed and retired', () => {
    expect(EMPLOYMENT_STATUS_OPTIONS).toContain('Employed');
    expect(EMPLOYMENT_STATUS_OPTIONS).toContain('Retired');
  });

  it('GENDER_OPTIONS has Male, Female, and Other', () => {
    expect(GENDER_OPTIONS).toContain('Male');
    expect(GENDER_OPTIONS).toContain('Female');
    expect(GENDER_OPTIONS).toContain('Other');
  });

  it('COUNTRY_OPTIONS includes South Africa', () => {
    expect(COUNTRY_OPTIONS).toContain('South Africa');
    expect(COUNTRY_OPTIONS.length).toBeGreaterThan(0);
  });

  it('OCCUPATION_OPTIONS has multiple professions', () => {
    expect(OCCUPATION_OPTIONS.length).toBeGreaterThan(5);
    expect(OCCUPATION_OPTIONS).toContain('Doctor');
    expect(OCCUPATION_OPTIONS).toContain('Accountant');
  });
});
