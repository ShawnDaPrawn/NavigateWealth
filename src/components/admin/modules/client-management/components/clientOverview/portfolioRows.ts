/**
 * "Portfolio summary" on the adviser's client Overview: one row per policy,
 * with what it covers or is worth and what it costs a month.
 *
 * Pure. The policies arrive normalised (each keyed field is also under its
 * product key), so a figure is read by its key, the way the overview totals
 * read it. A policy number has no key, so it is found by its field's name,
 * as the policy summary PDF finds it. Nothing is invented: a figure the
 * record does not hold reads "—".
 */
import type { Policy, SchemaField } from './policyFields';
import { numVal, strVal, sumInvestmentPremiums } from './policyFields';
import { CATEGORY_GROUP_MAP } from '../clientOverviewConstants';
import { fmt } from './format';

export interface PortfolioRow {
  id: string;
  name: string;
  /** The policy number, or "" when none is recorded. */
  number: string;
  category: string;
  coverOrValue: string;
  /** The monthly premium or contribution, or null when nothing is paid. */
  premium: number | null;
  updatedAt: string;
}

const CATEGORY_LABEL: Record<string, string> = {
  risk: 'Risk',
  medical: 'Medical aid',
  retirement: 'Retirement',
  investment: 'Investment',
  employee: 'Employee benefits',
  tax: 'Tax',
  estate: 'Estate',
};

const GROUP_ORDER = ['risk', 'medical', 'retirement', 'investment', 'employee', 'estate', 'tax'];

const PRODUCT_KEYS = [
  'retirement_fund_type',
  'retirement_product_type',
  'invest_product_type',
  'post_retirement_fixed_annuity_type',
  'medical_aid_plan_type',
];

const VALUE_KEYS = [
  'retirement_fund_value',
  'retirement_current_value',
  'post_retirement_capital_value',
  'invest_current_value',
  'invest_guaranteed_capital',
  'estate_trust_value',
  'eb_pension_fund_value',
  'eb_provident_fund_value',
];

/** Every monthly amount on an employee benefits policy, added up as the totals do. */
const EB_PREMIUM_KEYS = [
  'eb_monthly_premium',
  'eb_risk_monthly_premium',
  'eb_retirement_contribution_employee',
  'eb_retirement_contribution_employer',
];

/** Lump-sum cover, life first. */
const RISK_COVER_KEYS = [
  'risk_life_cover',
  'risk_severe_illness',
  'risk_disability',
  'eb_life_cover',
  'eb_group_life_cover',
  'eb_group_disability',
];

/** Income protection pays a monthly benefit, temporary or permanent. */
const INCOME_COVER_KEYS = ['risk_temporary_icb', 'risk_permanent_icb', 'eb_group_ip_monthly'];

/** Whole rands, with "R" held to its amount by a no-break space. */
const money = (n: number) => fmt(Math.round(n)).replace('R ', 'R\u00a0');

const firstNumber = (policy: Policy, keys: string[]) =>
  keys.map((key) => numVal(policy, key)).find((v) => v > 0) ?? 0;

function coverOrValue(policy: Policy, group: string): string {
  if (group === 'risk' || group === 'employee') {
    const cover = firstNumber(policy, RISK_COVER_KEYS);
    if (cover > 0) return money(cover);
    const income = firstNumber(policy, INCOME_COVER_KEYS);
    if (income > 0) return `${money(income)} pm`;
  }
  const value = firstNumber(policy, VALUE_KEYS);
  if (value > 0) return money(value);
  const maturity = numVal(policy, 'invest_guaranteed_maturity_value');
  if (maturity > 0) return `${money(maturity)} at maturity`;
  const income = numVal(policy, 'post_retirement_fixed_annuity_income');
  if (income > 0) return `${money(income)} pm income`;
  return '—';
}

function premiumOf(policy: Policy, group: string): number | null {
  const premium =
    group === 'investment'
      ? sumInvestmentPremiums([policy])
      : group === 'estate'
        ? numVal(policy, 'estate_annual_fee') / 12
        : group === 'employee'
          ? EB_PREMIUM_KEYS.reduce((sum, key) => sum + numVal(policy, key), 0)
          : firstNumber(policy, [
              'risk_monthly_premium',
              'medical_aid_monthly_premium',
              'retirement_monthly_contribution',
            ]);
  return premium > 0 ? premium : null;
}

function policyNumber(policy: Policy, fields: SchemaField[] | undefined): string {
  const field = fields?.find((f) => /policy\s*(number|no)|reference/i.test(f.name || ''));
  const value = field ? policy.data?.[field.id] : undefined;
  return value === undefined || value === null ? '' : String(value).trim();
}

export function portfolioRows(
  policies: Policy[],
  fieldsByCategory: Record<string, SchemaField[] | undefined>,
): PortfolioRow[] {
  const rank = (policy: Policy) => {
    const index = GROUP_ORDER.indexOf(CATEGORY_GROUP_MAP[policy.categoryId] ?? '');
    return index === -1 ? GROUP_ORDER.length : index;
  };
  return [...policies]
    .sort((a, b) => rank(a) - rank(b) || a.providerName.localeCompare(b.providerName))
    .map((policy) => {
      const group = CATEGORY_GROUP_MAP[policy.categoryId] ?? '';
      const product = PRODUCT_KEYS.map((key) => strVal(policy, key)).find(Boolean);
      return {
        id: policy.id,
        name: product ? `${policy.providerName} ${product}` : policy.providerName,
        number: policyNumber(policy, fieldsByCategory[policy.categoryId]),
        category: CATEGORY_LABEL[group] ?? 'Other',
        coverOrValue: coverOrValue(policy, group),
        premium: premiumOf(policy, group),
        updatedAt: policy.updatedAt,
      };
    });
}
