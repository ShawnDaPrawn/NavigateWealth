/**
 * Facts from current policy rows. Read only the product definitions needed by
 * this form, in one batch. A failed read must not turn into a zero valuation.
 */
import {
  currentRetirementValue,
  monthlyPolicyPayment,
} from '../../../shared/budget/knownBudgetExpenses.ts';
import { policyAmounts } from '../../../shared/budget/policyAmounts.ts';
import { policyAmountsByKey } from './book-insights-core.ts';
import { DEFAULT_SCHEMAS } from './default-schemas.ts';
import type { KvSchema, SchemaField } from './integrations-types.ts';
import { productSchemas } from './repositories/vasco-record-repository.ts';

type Policy = { categoryId: string; archived?: boolean; data: Record<string, unknown> };

export function policyRows(raw: unknown): Policy[] {
  const wrapped = raw as { policies?: unknown; value?: unknown } | null;
  const rows = Array.isArray(raw) ? raw : (wrapped?.policies ?? wrapped?.value);
  if (!Array.isArray(rows)) return [];
  return rows.filter(
    (row) => typeof row?.categoryId === 'string' && row.data && typeof row.data === 'object',
  );
}

const SAVINGS = 'retirement_fund_value_total';
const CONTRIBUTION = 'retirement_monthly_contribution';
const MEMBERS = 'derived:medical_scheme_members';
const FUNDS = new Set([
  'retirement_planning',
  'retirement_pre',
  'employee_benefits_retirement',
  'employee_benefits',
]);

/** Some older rows use product keys directly. An actual schema field, even
 * a cleared one, supersedes an older copy stored under its reporting key. */
function workplaceFields(row: Policy, fields: SchemaField[]): SchemaField[] {
  const configured = new Set(
    fields.filter((f) => row.data[f.id] !== undefined).map((f) => f.keyId),
  );
  const aliases = [
    'eb_pension_fund_value',
    'eb_provident_fund_value',
    'eb_retirement_contribution_employee',
    'eb_retirement_contribution_employer',
  ]
    .filter(
      (key) =>
        row.data[key] !== undefined && !configured.has(key) && !fields.some((f) => f.id === key),
    )
    .map((key) => ({ id: key, keyId: key, name: key }));
  return [...fields, ...aliases];
}

export async function prefillPolicyValues(
  policies: Policy[],
  requested: readonly string[],
): Promise<Record<string, number>> {
  const retirement = requested.includes(SAVINGS) || requested.includes(CONTRIBUTION);
  const medical = requested.includes(MEMBERS);
  const funds = retirement ? policies.filter((row) => FUNDS.has(row.categoryId)) : [];
  const scheme = medical
    ? policies.find((row) => row.categoryId === 'medical_aid' && !row.archived)
    : undefined;
  const categories = [
    ...new Set(funds.filter((row) => !row.archived).map((row) => row.categoryId)),
  ];
  if (scheme) categories.push(scheme.categoryId);
  const stored = categories.length ? await productSchemas.getMany(categories) : [];
  const fields = new Map(
    categories.map((id, i) => {
      const schema = stored[i] ?? (DEFAULT_SCHEMAS[id] as KvSchema | undefined);
      return [id, schema?.fields ?? []] as const;
    }),
  );
  const values: Record<string, number> = {};
  if (scheme) {
    // Only the primary scheme's actual covered dependants qualify. No
    // recorded count is different from zero dependants (main member only).
    const column = fields.get(scheme.categoryId)?.find((f) => f.keyId === 'medical_aid_dependents');
    const count =
      column && scheme.data[column.id] !== undefined
        ? scheme.data[column.id]
        : scheme.data.medical_aid_dependents;
    const n = typeof count === 'string' && count.trim() ? Number(count) : count;
    if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) values[MEMBERS] = n + 1;
  }
  if (funds.length) {
    // Use the register once, never add copies cached on the profile. Archived
    // rows leave zero behind even if the previous totals are still cached.
    let capital = 0;
    let monthly = 0;
    for (const policy of funds) {
      if (policy.archived) continue;
      const columns = fields.get(policy.categoryId) ?? [];
      if (policy.categoryId.startsWith('employee_benefits')) {
        const amounts = policyAmountsByKey(policy, workplaceFields(policy, columns));
        capital += (amounts.eb_pension_fund_value ?? 0) + (amounts.eb_provident_fund_value ?? 0);
        monthly +=
          (amounts.eb_retirement_contribution_employee ?? 0) +
          (amounts.eb_retirement_contribution_employer ?? 0);
      } else {
        // Share the portal's field precedence, including explicit zeroes and cleared columns.
        const data = policyAmounts(policy.categoryId, policy.data, columns);
        capital += currentRetirementValue(policy.categoryId, data);
        monthly += monthlyPolicyPayment(policy.categoryId, data);
      }
    }
    values[SAVINGS] = capital;
    values[CONTRIBUTION] = monthly;
  }
  return values;
}
