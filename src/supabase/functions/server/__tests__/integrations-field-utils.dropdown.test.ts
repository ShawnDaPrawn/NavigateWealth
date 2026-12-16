import { describe, expect, it } from 'vitest';
import { coerceFieldValue } from '../integrations-field-utils.ts';
import type { SchemaField } from '../integrations-types.ts';

const parties: SchemaField = {
  id: 'ret_post_fixed_parties',
  name: 'Parties',
  type: 'dropdown',
  options: ['Single Life', 'Joint Life'],
};

const benefit: SchemaField = {
  id: 'eb_3',
  name: 'Benefit Type',
  type: 'dropdown',
  options: ['Group Life', 'Group Disability', 'Group Income Protection', 'Funeral Cover'],
};

// Option lists as the production product structures hold them (2026-12-16).
const lateJoinerPenalty: SchemaField = {
  id: 'sdgh84u5c',
  name: 'LJP',
  type: 'dropdown',
  options: ['0%', '5%', '25%', '50%', '75%'],
};

const preRetirementProduct: SchemaField = {
  id: 'ret_pre_2',
  name: 'Product Type',
  type: 'dropdown',
  options: ['Retirement Annuity', 'Pension Preservation', 'Provident Preservation'],
};

const postRetirementProduct: SchemaField = {
  id: 'ret_post_2',
  name: 'Product Type',
  type: 'dropdown',
  options: ['Living Annuity', 'Life Annuity', 'Hybrid Annuity'],
};

const waitingPeriod: SchemaField = {
  id: 'ssfm1pe4m',
  name: 'ICB Waiting Period',
  type: 'dropdown',
  options: ['1 - Month', '3 - Month', '6 - month', '7 - Day'],
};

const riskApproval: SchemaField = {
  id: '5avuov0fs',
  name: 'Type',
  type: 'dropdown',
  options: ['Approved', 'Unapproved'],
};

const fundType: SchemaField = {
  id: 'eb_ret_3',
  name: 'Fund Type',
  type: 'dropdown',
  options: ['Pension Fund', 'Provident Fund'],
};

describe('coerceFieldValue — dropdown options in production', () => {
  it('resolves every option to itself, however it is cased or spaced', () => {
    for (const field of [
      parties,
      benefit,
      lateJoinerPenalty,
      preRetirementProduct,
      postRetirementProduct,
      waitingPeriod,
      riskApproval,
      fundType,
    ]) {
      for (const option of field.options ?? []) {
        expect(coerceFieldValue(field, option)).toEqual({ value: option });
        expect(coerceFieldValue(field, ` ${option.toUpperCase()} `)).toEqual({ value: option });
      }
    }
  });

  it('stores the late-joiner penalty that was sent, not the first option inside it', () => {
    // The old first-partial match stored 50% as 0%, and 25% and 75% as 5%.
    expect(coerceFieldValue(lateJoinerPenalty, '50%')).toEqual({ value: '50%' });
    expect(coerceFieldValue(lateJoinerPenalty, '25%')).toEqual({ value: '25%' });
    expect(coerceFieldValue(lateJoinerPenalty, '75 %')).toEqual({ value: '75%' });
    expect(coerceFieldValue(lateJoinerPenalty, 'LJP 25%')).toEqual({ value: '25%' });
  });

  it('keeps an unapproved group risk benefit unapproved', () => {
    // "unapproved" contains "approved", the first option, which is what was stored.
    expect(coerceFieldValue(riskApproval, 'Unapproved')).toEqual({ value: 'Unapproved' });
    expect(coerceFieldValue(riskApproval, 'unapproved')).toEqual({ value: 'Unapproved' });
  });

  it('keeps resolving a label that names one option', () => {
    expect(coerceFieldValue(preRetirementProduct, 'Retirement Annuity Fund')).toEqual({
      value: 'Retirement Annuity',
    });
    expect(coerceFieldValue(preRetirementProduct, 'Provident Preservation Fund')).toEqual({
      value: 'Provident Preservation',
    });
    expect(coerceFieldValue(postRetirementProduct, 'Compulsory Life Annuity')).toEqual({
      value: 'Life Annuity',
    });
    expect(coerceFieldValue(waitingPeriod, '3 months')).toEqual({ value: '3 - Month' });
    expect(coerceFieldValue(fundType, 'Provident')).toEqual({ value: 'Provident Fund' });
  });

  it('refuses a label that fits more than one option instead of taking the first', () => {
    for (const [field, raw] of [
      [preRetirementProduct, 'Preservation Fund'],
      [postRetirementProduct, 'Annuity'],
      [waitingPeriod, 'Month'],
      [fundType, 'Fund'],
    ] as const) {
      const result = coerceFieldValue(field, raw);
      expect(result.value).toBe(raw);
      expect(result.error).toMatch(/must be one of/);
    }
  });
});

describe('coerceFieldValue — dropdown options', () => {
  it('resolves a case-insensitive exact option', () => {
    expect(coerceFieldValue(benefit, 'group life')).toEqual({ value: 'Group Life' });
    expect(coerceFieldValue(parties, 'joint life')).toEqual({ value: 'Joint Life' });
  });

  it('resolves a longer label that contains exactly one option', () => {
    expect(coerceFieldValue(benefit, 'Group Life Cover')).toEqual({ value: 'Group Life' });
  });

  it('does not rewrite a joint-life annuity when the value is only "Life"', () => {
    const result = coerceFieldValue(parties, 'Life');
    expect(result.value).toBe('Life');
    expect(result.error).toMatch(/Parties must be one of/);
  });

  it('does not treat a dash or the word Fund as the first option', () => {
    for (const raw of ['-', '—', 'Fund', '***']) {
      const result = coerceFieldValue(benefit, raw);
      expect(result.value).toBe(raw);
      expect(result.error).toMatch(/Benefit Type must be one of/);
    }
  });
});
