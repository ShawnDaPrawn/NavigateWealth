/**
 * Reading and aggregating values out of policy records.
 *
 * Split out of `clientOverviewUtils.ts` (1,650 lines), itself an earlier
 * extraction from `ClientOverviewTab.tsx`. Pure functions — no React, no
 * hooks, no I/O.
 */

import { isOpeningLumpSum } from '@/shared/budget/knownBudgetExpenses';
import { isShareOfSalary } from '@/shared/contributionShare';
import { isBusinessPurpose, isPurposeField, RISK_POLICY_PURPOSE_KEY } from '@/shared/policyPurpose';

// ── Shared types (relocated from ClientOverviewTab) ──────────────────────

export interface Policy {
  id: string;
  providerName: string;
  categoryId: string;
  data: Record<string, unknown>;
  /** The schedule or statement stored with the policy. */
  document?: unknown;
  /** When the policy was put on record, not when its cover started. */
  createdAt?: string;
  updatedAt: string;
}

export type GapStatus = 'good' | 'caution' | 'gap' | 'none';

/** Pillar health status derived from gap analysis */
export type PillarHealth = 'healthy' | 'attention' | 'critical' | 'no-data';

// ── Policy value access + aggregation ────────────────────────────────────

/**
 * Read a numeric value from policy.data by key.
 * After normalisation the data contains both field-ID and keyId entries,
 * so a simple direct lookup is sufficient.
 */
export const numVal = (policy: Policy, key: string): number => {
  const v = policy.data?.[key];
  if (v === undefined || v === null || v === '') return 0;
  const n = Number(v);
  return isNaN(n) ? 0 : n;
};

/**
 * Read a string value from policy.data by key.
 */
export const strVal = (policy: Policy, key: string): string | undefined => {
  const v = policy.data?.[key];
  if (v !== undefined && v !== null && v !== '' && typeof v === 'string') return v;
  return undefined;
};

export const sumField = (pols: Policy[], keyId: string): number =>
  pols.reduce((s, p) => s + numVal(p, keyId), 0);

/**
 * Sum investment monthly contributions, excluding lump-sum policies.
 *
 * When an investment policy's "Premium" field (invest_monthly_contribution)
 * equals its "Current Value" field (invest_current_value), the premium
 * represents the initial lump-sum investment — not a recurring monthly
 * contribution. This commonly happens when the AI extraction maps the
 * total investment amount to the schema's "Premium" field.
 *
 * Guard: skip the contribution when it matches the current value.
 */
export const sumInvestmentPremiums = (pols: Policy[]): number =>
  pols.reduce((s, p) => {
    const contribution = numVal(p, 'invest_monthly_contribution');
    if (contribution <= 0) return s;
    if (isOpeningLumpSum(contribution, numVal(p, 'invest_current_value'))) return s;
    return s + contribution;
  }, 0);

/** Sum the first non-zero value from a list of candidate keyIds per policy
 *  (avoids double-counting when e.g. retirement_fund_value and retirement_current_value
 *   both exist on the same policy) */
export const sumFirstNonZero = (pols: Policy[], ...keyIds: string[]): number =>
  pols.reduce((s, p) => {
    for (const k of keyIds) {
      const v = numVal(p, k);
      if (v > 0) return s + v;
    }
    return s;
  }, 0);

/**
 * The client's own risk cover: business cover (key person, buy and sell,
 * contingent liability) pays a business, not the client's family, so cover
 * totals leave it out. Premiums still count it. Data is normalised, so the
 * purpose is under its key; `rp_purpose` is the default field id.
 */
export const personalRiskCover = <T extends { data: Record<string, unknown> }>(pols: T[]): T[] =>
  pols.filter((p) => !isBusinessPurpose(p.data?.[RISK_POLICY_PURPOSE_KEY] ?? p.data?.rp_purpose));

/** The client's own risk cover: sums the keyIds over every policy that is not business cover. */
export const ownCover = (pols: Policy[], ...keyIds: string[]): number =>
  sumMultiField(personalRiskCover(pols), keyIds);

/**
 * What income protection pays: the temporary benefit first, and what follows
 * it where the permanent one is another amount. The one takes over from the
 * other, so the two are never added up.
 */
export function incomeBenefit(
  temporary: number,
  permanent: number,
): { first: number; then?: number } | null {
  const first = temporary > 0 ? temporary : permanent;
  if (!(first > 0)) return null;
  return permanent > 0 && permanent !== first ? { first, then: permanent } : { first };
}

/** Sum all specified keyIds per policy (for additive fields, e.g. EB premiums) */
export const sumMultiField = (pols: Policy[], keyIds: string[]): number =>
  pols.reduce((s, p) => s + keyIds.reduce((fs, k) => fs + numVal(p, k), 0), 0);

/** Every monthly amount an employee benefits policy can carry. */
export const EB_PREMIUM_KEYS = [
  'eb_monthly_premium',
  'eb_risk_monthly_premium',
  'eb_retirement_contribution_employee',
  'eb_retirement_contribution_employer',
];

/** A client's policies by the overview's kinds (`CATEGORY_GROUP_MAP`). */
export type PoliciesByKind = Partial<Record<string, Policy[]>>;

/** What a client pays a month, by kind of policy. */
export interface MonthlyPremiums {
  risk: number;
  medical: number;
  retirement: number;
  investment: number;
  employee: number;
  estate: number;
}

/** Added up here for every place that shows them, so no two of them disagree. */
export function monthlyPremiums(policies: PoliciesByKind): MonthlyPremiums {
  return {
    risk: sumField(policies.risk ?? [], 'risk_monthly_premium'),
    medical: sumField(policies.medical ?? [], 'medical_aid_monthly_premium'),
    retirement: sumField(policies.retirement ?? [], 'retirement_monthly_contribution'),
    investment: sumInvestmentPremiums(policies.investment ?? []),
    employee: sumMultiField(policies.employee ?? [], EB_PREMIUM_KEYS),
    // The estate fee is a yearly one.
    estate: sumField(policies.estate ?? [], 'estate_annual_fee') / 12,
  };
}

/** What the retirement policies are worth: the fund value, or the capital once they pay out. */
export const retirementValueOf = (pols: Policy[]): number =>
  sumFirstNonZero(
    pols,
    'retirement_fund_value',
    'retirement_current_value',
    'post_retirement_capital_value',
  );

/** What the investments are worth: the current value, or the capital a guarantee holds. */
export const investmentValueOf = (pols: Policy[]): number =>
  sumFirstNonZero(pols, 'invest_current_value', 'invest_guaranteed_capital');

/** The people on the medical aid besides the client; undefined where no policy records them. */
export function medicalDependants(pols: Policy[]): number | undefined {
  const recorded = pols
    .map((p) => p.data?.medical_aid_dependents)
    .filter((n) => n !== undefined && n !== null && n !== '' && Number(n) >= 0);
  return recorded.length > 0 ? recorded.reduce<number>((s, n) => s + Number(n), 0) : undefined;
}

// ── Gap status ─────────────────────────────────────────────────────────────

/** Derive worst gap status from a set of statuses */
export function worstGapStatus(statuses: GapStatus[]): PillarHealth {
  const filtered = statuses.filter((s) => s !== 'none');
  if (filtered.length === 0) return 'no-data';
  if (filtered.some((s) => s === 'gap')) return 'critical';
  if (filtered.some((s) => s === 'caution')) return 'attention';
  return 'healthy';
}

// ── Schema-driven policy normalisation ───────────────────────────────────

export interface SchemaField {
  id: string;
  keyId?: string;
  name?: string;
  type?: string;
}

/**
 * Given a policy's data and the schema fields for its category, return a new
 * data object where every entry that has a keyId is ALSO keyed by that keyId.
 * Original field-ID entries are preserved for backward compat.
 */
export function normalizePolicyData(
  data: Record<string, unknown>,
  schemaFields: SchemaField[],
): Record<string, unknown> {
  const out = { ...data };
  for (const field of schemaFields) {
    if (isShareOfSalary(field)) continue;
    if (field.keyId && data[field.id] !== undefined) {
      out[field.keyId] = data[field.id];
    }
  }
  // A field named "Purpose" with no key is still the purpose, as on the
  // Policies tab and the server, so business cover can be told apart.
  if (out[RISK_POLICY_PURPOSE_KEY] === undefined) {
    const named = schemaFields.find(
      (f) => !f.keyId && isPurposeField(f) && data[f.id] !== undefined,
    );
    if (named) out[RISK_POLICY_PURPOSE_KEY] = data[named.id];
  }
  return out;
}
