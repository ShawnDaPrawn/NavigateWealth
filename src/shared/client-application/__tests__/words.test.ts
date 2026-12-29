import { describe, expect, it } from 'vitest';
import {
  accountStatusLabel,
  applicationStatusLabel,
  requestedServices,
  urgencyLabel,
} from '../words';

describe('the words for the codes of an application', () => {
  it('says where it stands, and where the account stands', () => {
    expect(applicationStatusLabel('submitted')).toBe('Pending review');
    expect(applicationStatusLabel('declined')).toBe('Rejected');
    expect(accountStatusLabel('submitted_for_review')).toBe('Pending review');
    expect(accountStatusLabel('CLOSED')).toBe('Closed');
  });

  it('says how soon', () => {
    expect(urgencyLabel('within_3_months')).toBe('Within 3 months');
    expect(urgencyLabel('exploring')).toBe('Just exploring');
  });

  it('makes words of a code it does not know, and nothing of nothing', () => {
    expect(applicationStatusLabel('on_hold')).toBe('On hold');
    for (const label of [applicationStatusLabel, accountStatusLabel, urgencyLabel]) {
      expect(label(undefined)).toBe('');
      expect(label(null)).toBe('');
    }
  });

  it('puts what somebody typed beside "Other"', () => {
    expect(
      requestedServices({ accountReasons: ['Medical Aid', 'Other'], otherReason: ' A trust ' }),
    ).toEqual(['Medical Aid', 'Other: A trust']);
    expect(requestedServices({ accountReasons: ['Other'], otherReason: '' })).toEqual(['Other']);
    // Left behind in the form after "Other" was taken off again.
    expect(requestedServices({ accountReasons: ['Medical Aid'], otherReason: 'A trust' })).toEqual([
      'Medical Aid',
    ]);
    expect(requestedServices({})).toEqual([]);
  });
});
