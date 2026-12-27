import { describe, expect, it } from 'vitest';
import { MARITAL_STATUS_LABELS } from '../WillDraftingConstants';
import { willMaritalStatus } from '../willMaritalStatus';

describe('the marital status a will draft starts with', () => {
  it.each([
    // As the application form, the staff editor and the portal store a regime.
    ['Married', 'In Community of Property', 'married_cop'],
    ['married', 'in_community', 'married_cop'],
    ['married', 'community-of-property', 'married_cop'],
    ['Married', 'Out of Community of Property (with accrual)', 'married_anc'],
    ['married', 'out_community_accrual', 'married_anc'],
    ['married', 'antenuptial-with-accrual', 'married_anc'],
    ['Married', 'Out of Community of Property (without accrual)', 'married_anc_no_accrual'],
    ['married', 'antenuptial', 'married_anc_no_accrual'],
    ['married', 'customary-marriage', 'married_customary'],
    // No contract on record: in community of property, as the law has it.
    ['Married', undefined, 'married_cop'],
    ['Divorced', 'in_community', 'divorced'],
    ['Widowed', '', 'widowed'],
    ['Life Partner', '', 'single'],
    ['Single', 'in_community', 'single'],
    [undefined, undefined, 'single'],
  ])('for "%s", "%s" is %s', (status, regime, expected) => {
    expect(willMaritalStatus(status, regime)).toBe(expected);
    expect(MARITAL_STATUS_LABELS).toHaveProperty(expected);
  });
});
