/**
 * A group retirement policy's contributions are rands a month by their product
 * key, but a category's structure may record them as a share of salary. 7.5% of
 * salary is not R7.50 a month, so such a field is never added to a total or
 * shown as a premium.
 */
const CONTRIBUTIONS_IN_RANDS = new Set([
  'eb_retirement_contribution_employee',
  'eb_retirement_contribution_employer',
]);

/** Whether a structure's field holds a contribution as a percentage of salary. */
export function isShareOfSalary(field: { keyId?: string; type?: string }): boolean {
  return field.type === 'percentage' && CONTRIBUTIONS_IN_RANDS.has(field.keyId ?? '');
}
