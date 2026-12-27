/**
 * The client's policies as the portal lists them: one `ProductHolding` per
 * policy in `policies:client:{id}`, with its portfolio bucket, provider,
 * product, policy number, value, premium, status and when the record last
 * changed. Split out of client-portal-service.ts, which reads it through
 * `getPortfolioSummary`.
 */
import { isOpeningLumpSum } from '../../../shared/budget/knownBudgetExpenses.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('client-portal');

/** Per-product policy detail for PDF report tables */
export interface ProductHolding {
  id: string;
  category: string;
  provider: string;
  product: string;
  policyNumber: string;
  value: number;
  premium: number;
  status: string;
  /** When the practice last changed the policy record (ISO), if known. */
  updatedAt?: string;
}

/** A policy as the KV store holds it; every field may be missing. */
export interface PolicyRecord {
  [key: string]: unknown;
  id?: string;
  name?: string;
  provider?: string;
  coverAmount?: number;
  currentValue?: number;
  monthlyPremium?: number;
  category?: string;
  product_category?: string;
  productCategory?: string;
  status?: string;
  providerName?: string;
  categoryId?: string;
  archived?: boolean;
  data?: unknown;
}

/** Safe number extraction */
export function num(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && !isNaN(val)) return val;
  if (typeof val === 'string') {
    const parsed = parseFloat(val);
    return isNaN(parsed) ? fallback : parsed;
  }
  return fallback;
}

// ── Category → portfolio bucket mapping ────────────────
const CATEGORY_BUCKET: Record<string, string> = {
  risk_planning: 'life',
  medical_aid: 'medicalAid',
  retirement_planning: 'retirement',
  retirement_pre: 'retirement',
  retirement_post: 'retirement',
  retirement_post_fixed: 'retirement',
  investments: 'investment',
  investments_voluntary: 'investment',
  investments_guaranteed: 'investment',
  employee_benefits: 'employeeBenefits',
  employee_benefits_risk: 'employeeBenefits',
  employee_benefits_retirement: 'employeeBenefits',
  estate_planning: 'estate',
  tax_planning: 'tax',
  short_term: 'shortTerm',
};

/**
 * Where each figure is kept, in the order to trust it. A policy captured under
 * the retired parent schemas can hold an old id (`ret_3`, `inv_3`) beside the
 * current one (`ret_pre_3`, `inv_vol_3`). Imports and the policy form write the
 * current id, so an old id speaks only when the current one gives nothing, as
 * in the admin's totals (`integrations-derive.ts`).
 */
const SAVINGS_VALUE_FIELDS: Record<string, readonly string[]> = {
  retirement: [
    'retirement_fund_value',
    'retirement_current_value',
    'post_retirement_capital_value',
    'ret_pre_3',
    'ret_post_3',
    'ret_3',
  ],
  investment: ['invest_current_value', 'inv_vol_3', 'inv_gua_3', 'inv_3'],
};
const COVER_FIELDS = ['rp_2', 'rp_3', 'rp_4', 'rp_5', 'eb_risk_4', 'eb_ret_4', 'eb_4', 'tax_4'];
const PREMIUM_FIELDS = [
  'rp_6',
  'ma_6',
  'ret_pre_6',
  // Not ret_post_6: a living annuity's "Income Amount" is paid out.
  'inv_vol_6',
  // Not eb_risk_5 (disability cover) or eb_ret_5 (a percentage of salary).
  'eb_risk_7',
  'eb_5',
  'est_5',
  'ret_6',
  'inv_6',
];
// Not every "_2": rp_2 is the life cover, est_2 the executor, eb_*_2 the employer.
const PRODUCT_FIELDS = [
  'ret_pre_2',
  'ret_post_2',
  'ret_post_fixed_2',
  'inv_vol_2',
  'inv_gua_2',
  'ma_2',
  'eb_risk_3',
  'eb_ret_3',
  'eb_3',
  'tax_2',
  'ret_2',
  'inv_2',
];
const POLICY_NUMBER_FIELDS = [
  'rp_1',
  'ret_pre_1',
  'ret_post_1',
  'ret_post_fixed_1',
  'inv_vol_1',
  'inv_gua_1',
  'ma_1',
  'eb_risk_1',
  'eb_ret_1',
  'eb_1',
  'est_1',
  'tax_1',
  'ret_1',
  'inv_1',
];

/** The first of these fields with text in it. */
function firstText(data: Record<string, unknown>, fields: readonly string[]): string {
  const found = fields.find((id) => typeof data[id] === 'string' && (data[id] as string).trim());
  return found ? (data[found] as string).trim() : '';
}

/** The first of these fields with an amount in it; a blank or missing one is passed over. */
function firstFigure(data: Record<string, unknown>, fields: readonly string[]): number {
  return fields.map((id) => num(data[id])).find((amount) => amount > 0) ?? 0;
}

/** When a policy record last changed: `updatedAt`, else `createdAt`. */
function recordDate(p: PolicyRecord): string | undefined {
  const value = p.updatedAt || p.createdAt;
  return typeof value === 'string' && value ? value : undefined;
}

/** Build ProductHolding[] from the policies:client:{id} KV entry */
export function extractProductHoldings(policies: PolicyRecord[]): ProductHolding[] {
  if (!policies || !Array.isArray(policies)) return [];

  let skippedCount = 0;

  const holdings = policies
    .filter((p: PolicyRecord) => {
      if (!p || typeof p !== 'object') {
        skippedCount++;
        return false;
      }
      return !p.archived;
    })
    .map((p: PolicyRecord) => {
      const d = p.data;
      const catId = p.categoryId as string | undefined;
      const bucket = (catId ? CATEGORY_BUCKET[catId] : undefined) || 'other';
      // Guard: data must be a non-null plain object
      if (!d || typeof d !== 'object' || Array.isArray(d)) {
        log.info('Policy entry has missing or non-object data — skipping field extraction', {
          policyId: p.id,
          categoryId: catId,
          dataType: d === null ? 'null' : typeof d,
        });
        // Still produce a holding with metadata-level info
        return {
          id: (p.id as string | undefined) || `ph-${Math.random().toString(36).substring(2, 8)}`,
          category: bucket,
          provider: (p.providerName as string | undefined) || 'Provider',
          product: catId?.replace(/_/g, ' ') || 'Product',
          policyNumber: '-',
          value: 0,
          premium: 0,
          status: p.archived ? 'Archived' : 'Active',
          updatedAt: recordDate(p),
        } satisfies ProductHolding;
      }

      const data = d as Record<string, unknown>;
      const allEntries = Object.entries(data);

      // The known fields first; then, for a custom schema, a field named for it.
      let policyNumber = firstText(data, POLICY_NUMBER_FIELDS);
      let productName = firstText(data, PRODUCT_FIELDS);
      let value = firstFigure(data, SAVINGS_VALUE_FIELDS[bucket] ?? []);
      let premium = 0;

      for (const [key, val] of allEntries) {
        if (typeof val !== 'string' || !val.trim()) continue;
        const lk = key.toLowerCase();
        if (!policyNumber && (lk.endsWith('_1') || /policy|reference/.test(lk))) {
          policyNumber = val.trim();
        }
        if (!productName && /type|plan/.test(lk)) productName = val.trim();
      }

      // Extract value and premium using common field name patterns.
      // Retirement and investment holdings keep the explicit current-value
      // mapping above so the assets tab only reflects current policy value.
      for (const [key, val] of allEntries) {
        // Skip non-primitive values (nested objects/arrays from custom schemas)
        if (val !== null && typeof val === 'object') continue;

        const lk = key.toLowerCase();
        const n = num(val);
        // Value: current value, cover amount, capital, fund value
        if (
          bucket !== 'retirement' &&
          bucket !== 'investment' &&
          (lk.includes('value') ||
            lk.includes('cover') ||
            lk.includes('capital') ||
            lk.includes('sum_assured') ||
            lk.includes('amount')) &&
          !lk.includes('maturity') &&
          !lk.includes('projected') &&
          n > 0 &&
          value === 0
        ) {
          value = n;
        }
        // Premium: monthly premium, contribution. Not "income": an annuity's
        // income is paid TO the client, and an income-protection benefit is
        // cover, so neither is money the client pays.
        if ((lk.includes('premium') || lk.includes('contribution')) && n > 0 && premium === 0) {
          premium = n;
        }
      }

      // Then the numbered fields of the default schemas.
      if (value === 0 && !SAVINGS_VALUE_FIELDS[bucket]) value = firstFigure(data, COVER_FIELDS);
      if (premium === 0) premium = firstFigure(data, PREMIUM_FIELDS);
      if (bucket === 'investment' && isOpeningLumpSum(premium, value)) premium = 0;

      return {
        id: (p.id as string | undefined) || `ph-${Math.random().toString(36).substring(2, 8)}`,
        category: bucket,
        provider: (p.providerName as string | undefined) || 'Provider',
        product: productName || catId?.replace(/_/g, ' ') || 'Product',
        policyNumber: policyNumber || '-',
        value,
        premium,
        status: p.archived ? 'Archived' : 'Active',
        updatedAt: recordDate(p),
      } satisfies ProductHolding;
    });

  if (skippedCount > 0) {
    log.warn('Skipped non-object entries in policies array during product holdings extraction', {
      skippedCount,
    });
  }

  return holdings;
}
