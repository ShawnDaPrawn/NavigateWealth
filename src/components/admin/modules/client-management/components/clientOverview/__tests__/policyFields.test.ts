/**
 * Reading figures out of a policy record by the key its schema gives a field.
 */
import { describe, expect, it } from 'vitest';
import { normalizePolicyData, sumField, type Policy } from '../policyFields';

const policy = (data: Record<string, unknown>): Policy => ({
  id: 'p1',
  providerName: 'Example Life',
  categoryId: 'employee_benefits_retirement',
  data,
  updatedAt: '2026-12-01T00:00:00Z',
});

describe('normalizePolicyData', () => {
  it('does not turn a percentage of salary into rands a month', () => {
    // As the default schema stores a pension fund: 7.5% each, not R7.50 each,
    // which the overview added to the premiums and the schedule printed as R15.
    const schema = [
      {
        id: 'eb_ret_5',
        name: 'Employee contribution %',
        type: 'percentage',
        keyId: 'eb_retirement_contribution_employee',
      },
      { id: 'eb_ret_4', name: 'Fund value', type: 'currency', keyId: 'eb_pension_fund_value' },
    ];
    const read = policy(normalizePolicyData({ eb_ret_5: 7.5, eb_ret_4: 600_000 }, schema));
    expect(sumField([read], 'eb_retirement_contribution_employee')).toBe(0);
    expect(sumField([read], 'eb_pension_fund_value')).toBe(600_000);
    // The value stays readable under its own field.
    expect(read.data.eb_ret_5).toBe(7.5);
  });

  it('keeps a contribution in rands, and every other percentage', () => {
    const data = normalizePolicyData({ a: 1_200, b: 6 }, [
      { id: 'a', type: 'currency', keyId: 'eb_retirement_contribution_employee' },
      { id: 'b', type: 'percentage', keyId: 'retirement_assumptions_escalation' },
    ]);
    expect(data.eb_retirement_contribution_employee).toBe(1_200);
    expect(data.retirement_assumptions_escalation).toBe(6);
  });
});
