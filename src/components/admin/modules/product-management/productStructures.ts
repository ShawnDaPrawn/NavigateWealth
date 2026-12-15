/**
 * The Products tab: every product structure, in the order an adviser thinks
 * of them, with what each one still needs (design PM-Products).
 */
import type { ProductCategoryId } from './types';

interface StructureGroup {
  group: string;
  rows: { id: ProductCategoryId; name: string }[];
}

export const STRUCTURE_GROUPS: StructureGroup[] = [
  { group: 'Risk', rows: [{ id: 'risk_planning', name: 'Risk planning' }] },
  { group: 'Medical', rows: [{ id: 'medical_aid', name: 'Medical aid' }] },
  {
    group: 'Retirement',
    rows: [
      { id: 'retirement_pre', name: 'Pre-retirement' },
      { id: 'retirement_post', name: 'Post-retirement (living annuity)' },
      { id: 'retirement_post_fixed', name: 'Post-retirement (fixed annuity)' },
    ],
  },
  {
    group: 'Investments',
    rows: [
      { id: 'investments_voluntary', name: 'Voluntary investments' },
      { id: 'investments_guaranteed', name: 'Guaranteed investments' },
    ],
  },
  {
    group: 'Employee benefits',
    rows: [
      { id: 'employee_benefits_risk', name: 'Employee benefits (risk)' },
      { id: 'employee_benefits_retirement', name: 'Employee benefits (retirement)' },
      { id: 'employee_benefits', name: 'Employee benefits (general)' },
    ],
  },
  {
    group: 'Tax and estate',
    rows: [
      { id: 'tax_planning', name: 'Tax planning' },
      { id: 'estate_planning', name: 'Estate planning' },
    ],
  },
];

export const STRUCTURE_IDS: readonly ProductCategoryId[] = STRUCTURE_GROUPS.flatMap((g) =>
  g.rows.map((r) => r.id),
);

/** The structure open on its own page (`?structure=`), or null for the list. */
export function openStructureId(params: URLSearchParams): ProductCategoryId | null {
  const id = params.get('structure');
  return id && (STRUCTURE_IDS as readonly string[]).includes(id) ? (id as ProductCategoryId) : null;
}

export function structureName(id: string): string {
  for (const g of STRUCTURE_GROUPS) {
    const row = g.rows.find((r) => r.id === id);
    if (row) return row.name;
  }
  return id;
}

/** A structure that is being merged into others and will go. */
export const RETIRING_STRUCTURES: Partial<Record<ProductCategoryId, string>> = {
  employee_benefits: 'Overlaps the risk and retirement structures above. Merge, then retire it.',
};

const FUNDS = { type: 'fund_table', label: 'Funds' };
const BENEFICIARIES = { type: 'beneficiary_table', label: 'Beneficiaries' };

/** The fields a structure should have and may not have yet. */
const EXPECTED: Partial<Record<ProductCategoryId, { type: string; label: string }[]>> = {
  retirement_pre: [FUNDS, BENEFICIARIES],
  retirement_post: [FUNDS, BENEFICIARIES],
  investments_voluntary: [FUNDS],
  employee_benefits_retirement: [FUNDS],
};

/** "Funds and Beneficiaries to add", or '' when nothing is missing. */
export function structureToAdd(id: ProductCategoryId, fields: { type?: string }[]): string {
  const missing = (EXPECTED[id] ?? []).filter((need) => !fields.some((f) => f.type === need.type));
  if (missing.length === 0) return '';
  return `${missing.map((need) => need.label).join(' and ')} to add`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Saved 28 Sep 2026", or '' for a structure that was never saved. */
export function savedLabel(updatedAt?: string): string {
  if (!updatedAt) return '';
  const date = new Date(updatedAt);
  if (Number.isNaN(date.getTime())) return '';
  return `Saved ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}
