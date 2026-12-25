/**
 * The client's policies as the portal lists them: one `ProductHolding` per
 * policy in `policies:client:{id}`, with its portfolio bucket, provider,
 * product, policy number, value, premium, status and when the record last
 * changed. Split out of client-portal-service.ts, which reads it through
 * `getPortfolioSummary`.
 */
import {
  currentInvestmentValue,
  currentRetirementValue,
  derivePolicyBudgetExpenses,
  monthlyPolicyPayment,
  toAmount,
} from '../../../shared/budget/knownBudgetExpenses.ts';
import { policyAmounts } from '../../../shared/budget/policyAmounts.ts';
import { productSchemas } from './repositories/vasco-record-repository.ts';
import type { SchemaField } from './integrations-types.ts';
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
  /** Fallback for the schedule and Policies, never a current asset valuation. */
  guaranteedCapital?: number;
  /** Monthly protection benefit, kept out of capital totals. */
  monthlyIncomeCover?: number;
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

/** Fetch only product definitions in use, in one bounded read. No policy is rewritten. */
export async function portfolioHoldings(policies: PolicyRecord[]) {
  const categories = new Set([
    'risk_planning',
    'retirement_planning',
    'retirement_pre',
    'retirement_post',
    'medical_aid',
    'investments',
    'investments_voluntary',
    'investments_guaranteed',
    'estate_planning',
    'employee_benefits_risk',
    'employee_benefits_retirement',
  ]);
  const ids = [
    ...new Set(
      policies.flatMap((p) =>
        !p?.archived && p?.categoryId && categories.has(p.categoryId) ? [p.categoryId] : [],
      ),
    ),
  ];
  const schemas = new Map<string, SchemaField[]>();
  if (ids.length) {
    try {
      const stored = await productSchemas.getMany(ids);
      ids.forEach((id, i) => {
        const fields = stored[i]?.fields;
        if (Array.isArray(fields)) schemas.set(id, fields);
      });
    } catch (error) {
      // eb_risk_5 can mean either disability cover or monthly contribution.
      // Only trust explicitly keyed amounts when that layout cannot be read.
      schemas.set('employee_benefits_risk', []);
      schemas.set('employee_benefits_retirement', []);
      log.error('Could not load policy field definitions', error as Error);
    }
  }
  const mapped = policies.map((p) => {
    const category = p?.categoryId;
    if (
      !category ||
      category === 'employee_benefits_risk' ||
      !p.data ||
      typeof p.data !== 'object' ||
      Array.isArray(p.data)
    )
      return p;
    return {
      ...p,
      data: policyAmounts(category, p.data as Record<string, unknown>, schemas.get(category)),
    };
  });
  return {
    productHoldings: extractProductHoldings(
      mapped,
      schemas.get('employee_benefits_risk'),
      schemas.get('employee_benefits_retirement'),
    ),
    policyBudgetExpenses: derivePolicyBudgetExpenses(mapped),
  };
}

function groupRisk(data: Record<string, unknown>, fields?: SchemaField[]) {
  function read(key: string, name: RegExp, defaultId: string) {
    const field =
      fields?.find((f) => f.keyId === key) ??
      fields?.find((f) => !f.keyId && name.test(f.name?.trim()));
    const id = fields ? field?.id : defaultId;
    return toAmount((id && data[id]) ?? data[key]);
  }
  // The older scheme uses one generic amount and a benefit-type selector.
  const generic = fields?.find((f) => !f.keyId && /^cover amount$/i.test(f.name?.trim()));
  const genericCover = generic ? toAmount(data[generic.id]) : 0;
  const benefit = String(data.eb_risk_3 ?? data.risk_product_type ?? '').trim();
  const monthly = /^(group )?income protection$/i.test(benefit);
  return {
    cover:
      read('eb_group_life_cover', /^life cover$/i, 'eb_risk_4') ||
      read('eb_group_disability', /^disability cover$/i, 'eb_risk_5') ||
      (monthly ? 0 : genericCover),
    income:
      read('eb_group_ip_monthly', /^income protection$/i, 'eb_risk_6') ||
      (monthly ? genericCover : 0),
    premium:
      read('eb_risk_monthly_premium', /^(monthly )?(premium|contribution)$/i, 'eb_risk_7') ||
      toAmount(data.eb_monthly_premium ?? data.eb_5),
  };
}

/** Build ProductHolding[] from the policies:client:{id} KV entry */
export function extractProductHoldings(
  policies: PolicyRecord[],
  employeeFields?: SchemaField[],
  pensionFields?: SchemaField[],
): ProductHolding[] {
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
      let monthlyIncomeCover = 0;
      let guaranteedCapital = 0;

      if (bucket === 'retirement') {
        value = currentRetirementValue(catId ?? '', data);
      } else if (bucket === 'investment') {
        value = currentInvestmentValue(data);
        guaranteedCapital = toAmount(data.inv_gua_3 ?? data.invest_guaranteed_capital);
      } else if (bucket === 'life') {
        value =
          toAmount(data.rp_2 ?? data.risk_life_cover) ||
          toAmount(data.rp_3 ?? data.risk_severe_illness) ||
          toAmount(data.rp_4 ?? data.risk_disability);
        monthlyIncomeCover =
          toAmount(data.rp_5 ?? data.risk_temporary_icb) + toAmount(data.risk_permanent_icb);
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
          !lk.includes('income') &&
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
        if (
          lk !== 'eb_retirement_contribution_employer' &&
          (lk.includes('premium') || lk.includes('contribution')) &&
          n > 0 &&
          premium === 0
        ) {
          premium = n;
        }
      }

      // Preserve the older numbered fields for categories without budget rules.
      for (const [key, val] of allEntries) {
        // Skip non-primitive values
        if (val !== null && typeof val === 'object') continue;

        const n = num(val);
        if (n <= 0) continue;
        // Value fields
        if (
          bucket !== 'retirement' &&
          bucket !== 'investment' &&
          ['eb_4', 'eb_ret_4', 'tax_4'].includes(key)
        ) {
          if (value === 0) value = n;
        }
        if ((key === 'eb_5' || key === 'eb_ret_5') && premium === 0) premium = n;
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

      if (catId === 'employee_benefits_risk') {
        const group = groupRisk(data, employeeFields);
        value = group.cover;
        monthlyIncomeCover = group.income;
        premium = group.premium;
      } else if (catId === 'employee_benefits_retirement') {
        // A fund can have two contributions. Only the employee's is a cost
        // to the member, regardless of field names or their order.
        const key = 'eb_retirement_contribution_employee';
        const field =
          pensionFields?.find((f) => f.keyId === key) ??
          pensionFields?.find(
            (f) => !f.keyId && /^(monthly|employee) contribution$/i.test(f.name?.trim()),
          );
        const id = pensionFields ? field?.id : 'eb_ret_5';
        premium = toAmount(id && data[id] !== undefined ? data[id] : data[key]);
      } else if (catId && bucket !== 'employeeBenefits' && bucket !== 'other' && bucket !== 'tax') {
        premium = monthlyPolicyPayment(catId, data);
      }
      return {
        id: (p.id as string | undefined) || `ph-${Math.random().toString(36).substring(2, 8)}`,
        category: bucket,
        provider: (p.providerName as string | undefined) || 'Provider',
        product: productName || catId?.replace(/_/g, ' ') || 'Product',
        policyNumber: policyNumber || '-',
        value,
        ...(guaranteedCapital > 0 && { guaranteedCapital }),
        ...(monthlyIncomeCover > 0 && { monthlyIncomeCover }),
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
