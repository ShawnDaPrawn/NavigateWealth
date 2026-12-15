/**
 * Values of a policy captured under the retired general Employee Benefits
 * structure (owner, 2026-12-15), carried onto the product chosen for it:
 * Employee Benefits (Risk) or (Retirement).
 *
 * The general structure's fields are `eb_1`…`eb_6` (and `eb_inception`). The
 * products' field ids do not line up with them, and the frontend fallback and
 * the server's schema give the same id different meanings (`eb_risk_5` is a
 * contribution in one and disability cover in the other). So a value goes to
 * the product field of the same meaning, found by name, and a benefit or fund
 * type only to a dropdown that offers it. A value with no field of the same
 * meaning stays on the policy where it was: a total contribution is not split
 * into employee and employer contributions.
 */

/**
 * The general structure's field, and the names its value may go under, most
 * specific first. The short names ("Type", "Premium", "Contribution") are
 * those of the structures saved in production (read 2026-12-15).
 */
const LEGACY_FIELDS: ReadonlyArray<[string, readonly string[]]> = [
  ['eb_1', ['policy number']],
  ['eb_inception', ['date of inception']],
  ['eb_2', ['employer']],
  ['eb_3', ['benefit type', 'fund type', 'type']],
  ['eb_4', ['cover amount', 'life cover']],
  ['eb_5', ['monthly contribution', 'monthly premium', 'premium', 'contribution']],
  ['eb_6', ['notes']],
];

interface TargetField {
  id: string;
  name?: string;
  options?: readonly string[];
}

const filled = (value: unknown) =>
  value !== null && value !== undefined && !(typeof value === 'string' && value.trim() === '');

export function carryRetiredEmployeeBenefits(
  data: Record<string, unknown>,
  structure: ReadonlyArray<TargetField>,
): Record<string, unknown> {
  if (!LEGACY_FIELDS.some(([id]) => filled(data[id]))) return data;
  const carried = { ...data };
  for (const [sourceId, names] of LEGACY_FIELDS) {
    const value = carried[sourceId];
    if (!filled(value)) continue;
    const target = names
      .map((name) => structure.find((field) => (field.name || '').trim().toLowerCase() === name))
      .find((field) => !!field);
    if (!target || target.id === sourceId || filled(carried[target.id])) continue;
    // A type goes only where the dropdown offers it: "Pension Fund" is no risk benefit.
    if (target.options?.length && !target.options.includes(String(value))) continue;
    carried[target.id] = value;
  }
  return carried;
}
