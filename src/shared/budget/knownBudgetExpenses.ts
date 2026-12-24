/**
 * Monthly expenses the platform already knows about, so a budget doesn't
 * have to capture them again: repayments on the client's liabilities and
 * premiums or contributions on their policies.
 *
 * They are derived each time from the source records and never written into
 * `budgetExpenses`, so they stay in step with Assets & liabilities and
 * Policy details and are changed there (the same rule as linked policy
 * assets in utils/derivedPolicyAssets).
 *
 * Shared by the browser and the Edge Function. The
 * admin client profile holds the policy register and derives in the browser;
 * a client's own profile does not, so the portfolio summary derives the same
 * rows on the server (`client-portal-service.ts`) and sends them down. One
 * set of rules, so the adviser and the client see the same budget.
 */

import { policyAmounts, type AmountField } from './policyAmounts.ts';

/** A row of the `policies:client:{id}` register, as far as the rules read it. */
export interface PolicyExpenseSourceRecord {
  id?: unknown;
  categoryId?: unknown;
  category?: unknown;
  providerName?: unknown;
  archived?: unknown;
  data?: unknown;
}

export type BudgetCategory = 'needs' | 'wants' | 'savings';

export interface KnownBudgetExpense {
  id: string;
  /** Row title: the liability's name, or the policy's provider. */
  description: string;
  /** Second line: what the amount is, and the provider or policy number. */
  detail: string;
  /** Monthly amount in rands. */
  amount: number;
  category: BudgetCategory;
  source: 'liability' | 'policy';
}

interface PolicyExpenseRule {
  label: string;
  category: BudgetCategory;
  /** Premium fields: default-schema field IDs and their key IDs, in order. */
  keys: string[];
  /** Policy-number fields. */
  numberKeys: string[];
}

/**
 * Which policies cost the client money each month, and where.
 *
 * Insurance premiums are Needs; retirement and investment contributions are
 * Savings. Left out on purpose:
 *  - employee benefits: the employer deducts these before net pay, which is
 *    the income the budget starts from, so counting them would double-count;
 *  - post-retirement and guaranteed products: they pay out or were bought
 *    with a lump sum, so there is no monthly contribution;
 *  - tax planning: not a monthly cost.
 */
const POLICY_EXPENSE_RULES: Record<string, PolicyExpenseRule> = {
  risk_planning: {
    label: 'Life cover premium',
    category: 'needs',
    keys: ['rp_6', 'risk_monthly_premium'],
    numberKeys: ['rp_1'],
  },
  medical_aid: {
    label: 'Medical aid premium',
    category: 'needs',
    keys: ['ma_6', 'medical_aid_monthly_premium'],
    numberKeys: ['ma_1'],
  },
  estate_planning: {
    label: 'Estate plan premium',
    category: 'needs',
    keys: ['estate_monthly_premium', 'monthly_premium'],
    numberKeys: ['est_1'],
  },
  short_term: {
    label: 'Short-term insurance premium',
    category: 'needs',
    keys: [],
    numberKeys: [],
  },
  retirement_planning: {
    label: 'Retirement contribution',
    category: 'savings',
    keys: ['ret_6', 'ret_pre_6', 'retirement_monthly_contribution'],
    numberKeys: ['ret_1', 'ret_pre_1'],
  },
  retirement_pre: {
    label: 'Retirement contribution',
    category: 'savings',
    keys: ['ret_pre_6', 'ret_6', 'retirement_monthly_contribution'],
    numberKeys: ['ret_pre_1', 'ret_1'],
  },
  investments: {
    label: 'Investment contribution',
    category: 'savings',
    keys: ['inv_6', 'invest_monthly_contribution', 'inv_vol_6'],
    numberKeys: ['inv_1', 'inv_vol_1'],
  },
  investments_voluntary: {
    label: 'Investment contribution',
    category: 'savings',
    keys: ['inv_vol_6', 'invest_monthly_contribution', 'inv_6'],
    numberKeys: ['inv_vol_1', 'inv_1'],
  },
};

/** A field name that holds a premium amount, not its escalation or date. */
const PREMIUM_KEY = /premium|contribution/i;
const NOT_AN_AMOUNT = /escalat|increase|percent|pct|date|frequency|term|notes?$/i;

export function toAmount(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  return 0;
}

function firstText(data: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function premiumOf(data: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    // A cleared premium must not be resurrected from an older reporting key.
    if (data[key] === undefined) continue;
    const amount = toAmount(data[key]);
    if (
      amount > 0 ||
      /^(rp|ma|inv|inv_vol|ret|ret_pre)_6$/.test(key) ||
      key === 'retirement_monthly_contribution'
    )
      return amount;
  }
  // Custom schemas name their own fields: take the first one that is plainly
  // a premium or contribution amount.
  for (const [key, value] of Object.entries(data)) {
    if (value !== null && typeof value === 'object') continue;
    if (!PREMIUM_KEY.test(key) || NOT_AN_AMOUNT.test(key)) continue;
    const amount = toAmount(value);
    if (amount > 0) return amount;
  }
  return 0;
}

/** A deposit at least as large as the investment is its opening lump sum. */
export function recurringInvestmentContribution(contribution: number, value: number): number {
  return contribution > 0 && (value <= 0 || contribution < value) ? contribution : 0;
}

/** Current balances only. A fixed annuity pays income and has no owned capital. */
export function currentRetirementValue(category: string, data: Record<string, unknown>): number {
  if (category === 'retirement_post_fixed') return 0;
  const column =
    category === 'retirement_post'
      ? 'ret_post_3'
      : category === 'retirement_pre'
        ? 'ret_pre_3'
        : 'ret_3';
  if (data[column] !== undefined) return toAmount(data[column]);
  return (
    toAmount(data.ret_3 ?? data.ret_pre_3 ?? data.ret_post_3) ||
    toAmount(data.retirement_fund_value) ||
    toAmount(data.retirement_current_value) ||
    toAmount(data.post_retirement_capital_value)
  );
}

/** Keep current valuations separate from guaranteed capital and maturity payouts. */
export function currentInvestmentValue(data: Record<string, unknown>): number {
  return toAmount(data.inv_vol_3 ?? data.inv_3 ?? data.invest_current_value);
}

/** The same outflow feeds the policy row and the client's budget. */
export function monthlyPolicyPayment(category: string, data: Record<string, unknown>): number {
  const rule = POLICY_EXPENSE_RULES[category];
  if (!rule) return 0;
  if (category === 'estate_planning') {
    // The standard field labelled "Premium" maps to Annual Fee. A custom
    // monthly premium is already in rands per month.
    if (data.estate_monthly_premium !== undefined) return toAmount(data.estate_monthly_premium);
    const annual = toAmount(data.est_5 ?? data.estate_annual_fee);
    if (annual > 0) return annual / 12;
  }
  const payment = premiumOf(data, rule.keys);
  return category === 'investments' || category === 'investments_voluntary'
    ? recurringInvestmentContribution(payment, currentInvestmentValue(data))
    : payment;
}

/** Premiums and contributions on the client's active policies. */
export function derivePolicyBudgetExpenses(
  policies: readonly PolicyExpenseSourceRecord[] | null | undefined,
  schemas?: Record<string, readonly AmountField[]>,
): KnownBudgetExpense[] {
  if (!Array.isArray(policies)) return [];

  const expenses: KnownBudgetExpense[] = [];
  policies.forEach((policy: PolicyExpenseSourceRecord | null | undefined, index: number) => {
    if (!policy || typeof policy !== 'object' || policy.archived) return;
    if (!policy.data || typeof policy.data !== 'object' || Array.isArray(policy.data)) return;
    const categoryId = String(policy.categoryId || policy.category || '').trim();
    const rule = POLICY_EXPENSE_RULES[categoryId];
    if (!rule) return;

    const data = policyAmounts(
      categoryId,
      policy.data as Record<string, unknown>,
      schemas?.[categoryId],
    );
    const amount = monthlyPolicyPayment(categoryId, data);
    if (amount <= 0) return;

    const provider =
      (typeof policy.providerName === 'string' && policy.providerName.trim()) || 'Policy';
    const policyNumber = firstText(data, rule.numberKeys);
    const id = typeof policy.id === 'string' && policy.id ? policy.id : `row-${index + 1}`;
    expenses.push({
      id: `policy-expense:${id}`,
      description: provider,
      detail: policyNumber ? `${rule.label} · ${policyNumber}` : rule.label,
      amount,
      category: rule.category,
      source: 'policy',
    });
  });
  return expenses.sort((a, b) => b.amount - a.amount);
}

interface LiabilityLike {
  id?: unknown;
  name?: unknown;
  type?: unknown;
  customType?: unknown;
  provider?: unknown;
  monthlyPayment?: unknown;
}

/** Monthly repayments on the client's liabilities. Minimum repayments are Needs. */
export function deriveLiabilityBudgetExpenses(liabilities: unknown): KnownBudgetExpense[] {
  if (!Array.isArray(liabilities)) return [];

  const expenses: KnownBudgetExpense[] = [];
  liabilities.forEach((raw: unknown, index) => {
    if (!raw || typeof raw !== 'object') return;
    const liability = raw as LiabilityLike;
    const amount = toAmount(liability.monthlyPayment);
    if (amount <= 0) return;

    const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
    const type =
      (text(liability.type) === 'Other' && text(liability.customType)) || text(liability.type);
    const provider = text(liability.provider);
    const description = text(liability.name) || type || `Liability ${index + 1}`;
    expenses.push({
      id: `liability-expense:${text(liability.id) || index}`,
      description,
      detail: [type ? `${type} repayment` : 'Repayment', provider].filter(Boolean).join(' · '),
      amount,
      category: 'needs',
      source: 'liability',
    });
  });
  return expenses;
}
