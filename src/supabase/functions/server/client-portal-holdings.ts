/**
 * The client's policies as the portal lists them: one `ProductHolding` per
 * policy in `policies:client:{id}`, with its portfolio bucket, provider,
 * product, policy number, value, premium, status and when the record last
 * changed. Split out of client-portal-service.ts, which reads it through
 * `getPortfolioSummary`.
 */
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

      // Policy number: first string that looks like a policy/reference number
      let policyNumber = '';
      let productName = '';
      let value = 0;
      let premium = 0;

      if (bucket === 'retirement') {
        value = num(
          data.retirement_fund_value ??
            data.retirement_current_value ??
            data.post_retirement_capital_value ??
            data.ret_3 ??
            data.ret_pre_3 ??
            data.ret_post_3,
        );
      } else if (bucket === 'investment') {
        value = num(data.invest_current_value ?? data.inv_3 ?? data.inv_vol_3);
      }

      for (const [key, val] of allEntries) {
        const lk = key.toLowerCase();
        // Policy number fields end in _1 in standard schemas
        if (lk.endsWith('_1') || lk.includes('policy') || lk.includes('reference')) {
          if (typeof val === 'string' && val.trim() && !policyNumber) {
            policyNumber = val.trim();
          }
        }
        // Product type / plan fields typically _2 or _3
        if (lk.endsWith('_2') || lk.includes('type') || lk.includes('plan')) {
          if (typeof val === 'string' && val.trim() && !productName) {
            productName = val.trim();
          }
        }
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

      // Also try numbered field ID patterns from default schemas
      // rp_2=Life Cover, rp_6=Premium; ret_3/ret_pre_3=Current Value, ret_6/ret_pre_6=Premium
      // inv_3=Current Value, inv_6=Premium; ma_6=Premium; eb_4=Cover, eb_5=Contribution
      // tax_4=Amount Due/Refundable; est_5=Premium
      for (const [key, val] of allEntries) {
        // Skip non-primitive values
        if (val !== null && typeof val === 'object') continue;

        const n = num(val);
        if (n <= 0) continue;
        // Value fields
        if (
          bucket !== 'retirement' &&
          bucket !== 'investment' &&
          [
            'rp_2',
            'rp_3',
            'rp_4',
            'rp_5',
            'ret_3',
            'ret_pre_3',
            'ret_post_3',
            'inv_3',
            'inv_vol_3',
            'inv_gua_3',
            'eb_4',
            'eb_risk_4',
            'eb_ret_4',
            'tax_4',
          ].includes(key)
        ) {
          if (value === 0) value = n;
        }
        // Premium fields
        if (
          [
            'rp_6',
            'ret_6',
            'ret_pre_6',
            // Not ret_post_6: a living annuity's "Income Amount" is paid out.
            'inv_6',
            'inv_vol_6',
            'ma_6',
            'eb_5',
            'eb_risk_5',
            'eb_ret_5',
            'est_5',
          ].includes(key)
        ) {
          if (premium === 0) premium = n;
        }
        // Product type from numbered fields
        if (
          [
            'ret_2',
            'ret_pre_2',
            'ret_post_2',
            'inv_2',
            'inv_vol_2',
            'inv_gua_2',
            'eb_3',
            'eb_risk_3',
            'eb_ret_3',
            'ma_2',
            'tax_2',
          ].includes(key)
        ) {
          if (!productName && typeof val === 'string') productName = val;
        }
        // Policy number from _1 numbered fields
        if (
          [
            'rp_1',
            'ret_1',
            'ret_pre_1',
            'ret_post_1',
            'inv_1',
            'inv_vol_1',
            'inv_gua_1',
            'ma_1',
            'eb_1',
            'eb_risk_1',
            'eb_ret_1',
            'est_1',
            'tax_1',
          ].includes(key)
        ) {
          if (!policyNumber && typeof val === 'string') policyNumber = val;
        }
      }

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
