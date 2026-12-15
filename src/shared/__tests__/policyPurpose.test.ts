/**
 * The purpose of a risk policy: what counts as business cover.
 *
 * A policy with no purpose, or the purpose "Personal", is personal cover. Any
 * other purpose is business cover, so an option the firm adds in Product
 * Management ("Loan account", say) is business cover without a code change.
 */
import { describe, expect, it } from 'vitest';
import {
  RISK_POLICY_PURPOSES,
  isBusinessPurpose,
  isPurposeField,
  purposeLabel,
} from '@/shared/policyPurpose';

describe('policyPurpose', () => {
  it('treats no purpose and "Personal" as personal cover', () => {
    for (const value of [undefined, null, '', '   ', 'Personal', ' personal ', 'PERSONAL', 0]) {
      expect(isBusinessPurpose(value), String(value)).toBe(false);
    }
  });

  it('treats every other purpose as business cover, offered or added later', () => {
    for (const value of [...RISK_POLICY_PURPOSES.slice(1), 'Loan account']) {
      expect(isBusinessPurpose(value), value).toBe(true);
    }
  });

  it('reads the purpose as captured, trimmed', () => {
    expect(purposeLabel('  Key person ')).toBe('Key person');
    expect(purposeLabel(undefined)).toBe('');
  });
});

describe('isPurposeField', () => {
  it('finds the purpose by its key, or by its name when the key is not linked', () => {
    expect(isPurposeField({ keyId: 'risk_policy_purpose', name: 'Cover for' })).toBe(true);
    expect(isPurposeField({ name: 'Purpose' })).toBe(true);
    expect(isPurposeField({ name: 'Policy purpose' })).toBe(true);
    expect(isPurposeField({ name: 'Purpose of the loan', keyId: '' })).toBe(false);
    expect(isPurposeField({ name: 'Life Cover', keyId: 'risk_life_cover' })).toBe(false);
  });
});
