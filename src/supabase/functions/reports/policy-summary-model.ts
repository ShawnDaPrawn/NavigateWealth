/**
 * The policy summary's content (design Report-1 and Report-2), worked out
 * from a client's stored policies, their product structures and the
 * published Risk Planning needs analysis. Pure: no I/O, so every figure the
 * PDF prints is tested here.
 *
 * A field's meaning comes from its product key (`keyId`), the way the
 * client totals do (`integrations-derive.ts`), with the retired parent
 * structures' field ids mapped to their keys. A policy number has no key, so
 * it is found by its field's name. Business cover (a risk policy whose
 * purpose is not "Personal") is listed apart and left out of the personal
 * cover totals and the comparison with the needs analysis.
 *
 * @module reports/policy-summary-model
 */
import { isShareOfSalary } from '../../../shared/contributionShare.ts';
import { isBusinessPurpose, isPurposeField, purposeLabel } from '../../../shared/policyPurpose.ts';

export interface SummaryField {
  id: string;
  name: string;
  type?: string;
  keyId?: string;
}

export interface SummaryPolicy {
  id: string;
  categoryId: string;
  providerName: string;
  data: Record<string, unknown>;
  archived?: boolean;
  /** Provider updates published to the policy, newest last. */
  integrationSyncHistory?: Array<{ publishedAt?: string }>;
}

export interface SummaryNeed {
  riskType: string;
  grossNeed: number;
}

export interface PolicySummaryInput {
  client: { name: string; clientNumber: string; email: string; adviserName: string };
  policies: SummaryPolicy[];
  /** Each product structure's fields, by category id. */
  fieldsByCategory: Record<string, SummaryField[]>;
  /** The published Risk Planning needs analysis, when there is one. */
  riskNeeds: { publishedAt: string; needs: SummaryNeed[] } | null;
  /** The day the summary is for, YYYY-MM-DD. */
  asAt: string;
  /** Investment policy id → the goal it funds (the published goals analysis). */
  goalLinks?: Record<string, SummaryGoalLink>;
  /** The client's wills, from the will builder or the older records. */
  wills?: SummaryWills;
}

export interface SummaryGoalLink {
  name: string;
  status: 'On track' | 'At risk' | 'Critical';
}

export interface SummaryWill {
  /** How it stands, in words: "Draft, not signed", "Signed". */
  state: string;
  /** What the date is: "Updated 02 Dec 2026" is `{ label: 'Updated', day }`. */
  label: string;
  day: string;
  /** A signed will is on file. */
  signed: boolean;
}

export interface SummaryWills {
  last: SummaryWill | null;
  living: SummaryWill | null;
}

/** A section of the summary, in the order the overview lists them. */
const SECTIONS: Array<{ label: string; categories: string[] }> = [
  { label: 'Risk planning', categories: ['risk_planning'] },
  { label: 'Medical aid', categories: ['medical_aid'] },
  {
    label: 'Retirement planning',
    categories: [
      'retirement_planning',
      'retirement_pre',
      'retirement_post',
      'retirement_post_fixed',
    ],
  },
  {
    label: 'Investments',
    categories: ['investments', 'investments_voluntary', 'investments_guaranteed'],
  },
  {
    label: 'Employee benefits',
    categories: ['employee_benefits', 'employee_benefits_risk', 'employee_benefits_retirement'],
  },
  { label: 'Estate planning', categories: ['estate_planning'] },
  { label: 'Tax planning', categories: ['tax_planning'] },
];

export function sectionOf(categoryId: string): string {
  return SECTIONS.find((s) => s.categories.includes(categoryId))?.label ?? 'Other';
}

const sectionRank = (categoryId: string) => {
  const index = SECTIONS.findIndex((s) => s.categories.includes(categoryId));
  return index === -1 ? SECTIONS.length : index;
};

/** Field ids of the retired parent structures, and the keys they carried. */
const LEGACY_FIELD_KEYS: Record<string, string> = {
  ret_2: 'retirement_fund_type',
  ret_3: 'retirement_fund_value',
  ret_6: 'retirement_monthly_contribution',
  inv_2: 'invest_product_type',
  inv_3: 'invest_current_value',
  inv_6: 'invest_monthly_contribution',
};

const PREMIUM_KEYS = [
  'risk_monthly_premium',
  'medical_aid_monthly_premium',
  'retirement_monthly_contribution',
  'invest_monthly_contribution',
  'eb_monthly_premium',
  'eb_risk_monthly_premium',
];

/** A group retirement policy's two monthly contributions, added together. */
const EB_CONTRIBUTION_KEYS = [
  'eb_retirement_contribution_employee',
  'eb_retirement_contribution_employer',
];

export const VALUE_KEYS = [
  'retirement_fund_value',
  'retirement_current_value',
  'post_retirement_capital_value',
  'invest_current_value',
  'estate_trust_value',
];

/**
 * What a guaranteed investment pays out at maturity: a future amount, shown
 * as "at maturity" and never added to today's totals.
 */
export const MATURITY_KEYS = ['invest_guaranteed_maturity_value'];

/**
 * A fixed annuity's monthly income. It has no current value (its purchase
 * price is what was paid, not what it is worth), so the income is shown in
 * its place and never added to the totals.
 */
export const ANNUITY_INCOME_KEYS = ['post_retirement_fixed_annuity_income'];

export const PRODUCT_KEYS = [
  'retirement_fund_type',
  'retirement_product_type',
  'invest_product_type',
  'post_retirement_fixed_annuity_type',
];

export const RISK_KEYS = {
  life: 'risk_life_cover',
  severeIllness: 'risk_severe_illness',
  disability: 'risk_disability',
  incomeProtection: 'risk_temporary_icb',
} as const;

export type RiskBenefit = keyof typeof RISK_KEYS;
export const RISK_BENEFITS = Object.keys(RISK_KEYS) as RiskBenefit[];

/** The needs analysis's risk type for each column. */
const NEED_TYPES: Record<RiskBenefit, string> = {
  life: 'life',
  severeIllness: 'severeIllness',
  disability: 'disability',
  incomeProtection: 'incomeProtectionTemporary',
};

export const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[R\s,]/g, ''));
  return Number.isFinite(n) ? n : null;
};

export const text = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value).trim();

/** One policy's fields read by meaning. */
export class PolicyReader {
  constructor(
    private readonly policy: SummaryPolicy,
    private readonly fields: SummaryField[],
  ) {}

  /** The value of the first field carrying one of the keys, current fields before old ids. */
  byKey(keys: readonly string[]): unknown {
    for (const key of keys) {
      const field = this.fields.find((f) => f.keyId === key && !isShareOfSalary(f));
      const value = field ? this.policy.data[field.id] : undefined;
      if (value !== undefined && value !== null && value !== '') return value;
    }
    for (const [fieldId, key] of Object.entries(LEGACY_FIELD_KEYS)) {
      if (!keys.includes(key) || this.fields.some((f) => f.id === fieldId)) continue;
      const value = this.policy.data[fieldId];
      if (value !== undefined && value !== null && value !== '') return value;
    }
    return undefined;
  }

  amount(keys: readonly string[]): number | null {
    return num(this.byKey(keys));
  }

  /** Each key's amount added up; null when none is given. */
  sum(keys: readonly string[]): number | null {
    const given = keys.map((key) => this.amount([key])).filter((v): v is number => v !== null);
    return given.length === 0 ? null : given.reduce((total, v) => total + v, 0);
  }

  byName(pattern: RegExp): unknown {
    const field = this.fields.find((f) => pattern.test(f.name || ''));
    return field ? this.policy.data[field.id] : undefined;
  }

  inception(): string {
    const key = this.fields.find((f) => (f.keyId ?? '').endsWith('date_of_inception'));
    const value = key ? this.policy.data[key.id] : this.byName(/inception|start date/i);
    return text(value);
  }

  /** The value of the first field of a type, such as `beneficiary_table`. */
  ofType(type: string): unknown {
    const field = this.fields.find((f) => f.type === type);
    return field ? this.policy.data[field.id] : undefined;
  }

  purpose(): string {
    const field = this.fields.find((f) => isPurposeField(f));
    if (!field) return '';
    return purposeLabel(this.policy.data[field.id]);
  }
}

/**
 * A policy's monthly premium or contribution. A group retirement policy's
 * employee and employer contributions are both paid in, so they are added
 * together, as `eb_total_premium` does.
 */
export function premiumOf(reader: PolicyReader): number | null {
  return reader.sum(EB_CONTRIBUTION_KEYS) ?? reader.amount(PREMIUM_KEYS);
}

export interface SummaryPolicyRow {
  id: string;
  section: string;
  categoryId: string;
  provider: string;
  purpose: string;
  product: string;
  policyNumber: string;
  inception: string;
  /** Risk policies: life cover; others: the policy's value. */
  coverOrValue: { amount: number; kind: 'life' | 'value' | 'maturity' } | null;
  premium: number | null;
}

export interface RiskRow {
  id: string;
  provider: string;
  policyNumber: string;
  purpose: string;
  cover: Record<RiskBenefit, number | null>;
  premium: number | null;
}

export type RiskTotals = Record<RiskBenefit, number> & { premium: number };

export interface PolicySummary {
  client: PolicySummaryInput['client'];
  asAt: string;
  overview: {
    policies: number;
    providers: number;
    monthlyPremiums: number;
    cover: Record<RiskBenefit, number>;
    businessCover: number;
    retirementSavings: number;
    investments: number;
  };
  policies: SummaryPolicyRow[];
  risk: {
    personal: RiskRow[];
    personalTotals: RiskTotals;
    business: RiskRow[];
    businessTotals: RiskTotals;
    /** Against the published needs analysis, when there is one. */
    needs: {
      publishedAt: string;
      need: Record<RiskBenefit, number | null>;
      /** Personal cover less the need: negative is short. */
      difference: Record<RiskBenefit, number | null>;
    } | null;
  };
}

/** What a risk policy covers, in words, for the overview's Product column. */
function riskProduct(cover: Record<RiskBenefit, number | null>): string {
  const has = (benefit: RiskBenefit) => (cover[benefit] ?? 0) > 0;
  const parts = [
    has('life') && 'life',
    has('severeIllness') && 'illness',
    has('disability') && 'disability',
    has('incomeProtection') && 'income',
  ].filter(Boolean) as string[];
  if (parts.length === 0) return 'Risk cover';
  const sentence =
    parts.length === 1
      ? `${parts[0]} cover`
      : parts.length === 2
        ? `${parts[0]} and ${parts[1]} cover`
        : parts.join(', ');
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

const emptyTotals = (): RiskTotals => ({
  life: 0,
  severeIllness: 0,
  disability: 0,
  incomeProtection: 0,
  premium: 0,
});

function addTo(totals: RiskTotals, row: RiskRow) {
  for (const benefit of RISK_BENEFITS) totals[benefit] += row.cover[benefit] ?? 0;
  totals.premium += row.premium ?? 0;
}

export const policyNumberOf = (reader: PolicyReader): string =>
  text(reader.byName(/policy\s*(number|no)|reference/i));

export function buildPolicySummary(input: PolicySummaryInput): PolicySummary {
  const active = input.policies
    .filter((policy) => !policy.archived)
    .sort(
      (a, b) =>
        sectionRank(a.categoryId) - sectionRank(b.categoryId) ||
        a.providerName.localeCompare(b.providerName),
    );

  const rows: SummaryPolicyRow[] = [];
  const personal: RiskRow[] = [];
  const business: RiskRow[] = [];
  let retirementSavings = 0;
  let investments = 0;

  for (const policy of active) {
    const reader = new PolicyReader(policy, input.fieldsByCategory[policy.categoryId] ?? []);
    const section = sectionOf(policy.categoryId);
    const policyNumber = policyNumberOf(reader);
    const premium = premiumOf(reader);

    if (policy.categoryId === 'risk_planning') {
      const cover = Object.fromEntries(
        RISK_BENEFITS.map((benefit) => [benefit, reader.amount([RISK_KEYS[benefit]])]),
      ) as Record<RiskBenefit, number | null>;
      const purpose = reader.purpose();
      const risk: RiskRow = {
        id: policy.id,
        provider: policy.providerName,
        policyNumber,
        purpose,
        cover,
        premium,
      };
      (isBusinessPurpose(purpose) ? business : personal).push(risk);
      rows.push({
        id: policy.id,
        section,
        categoryId: policy.categoryId,
        provider: policy.providerName,
        purpose,
        product: riskProduct(cover),
        policyNumber,
        inception: reader.inception(),
        coverOrValue: cover.life ? { amount: cover.life, kind: 'life' } : null,
        premium,
      });
      continue;
    }

    const value = reader.amount(VALUE_KEYS);
    if (section === 'Retirement planning') retirementSavings += value ?? 0;
    if (section === 'Investments') investments += value ?? 0;
    const maturity = value === null ? reader.amount(MATURITY_KEYS) : null;
    rows.push({
      id: policy.id,
      section,
      categoryId: policy.categoryId,
      provider: policy.providerName,
      purpose: '',
      product:
        text(reader.byKey(PRODUCT_KEYS)) || text(reader.byName(/product|fund type|plan type/i)),
      policyNumber,
      inception: reader.inception(),
      coverOrValue:
        value !== null
          ? { amount: value, kind: 'value' }
          : maturity !== null
            ? { amount: maturity, kind: 'maturity' }
            : null,
      premium,
    });
  }

  const personalTotals = emptyTotals();
  personal.forEach((row) => addTo(personalTotals, row));
  const businessTotals = emptyTotals();
  business.forEach((row) => addTo(businessTotals, row));

  let needs: PolicySummary['risk']['needs'] = null;
  if (input.riskNeeds) {
    const need = Object.fromEntries(
      RISK_BENEFITS.map((benefit) => {
        const found = input.riskNeeds!.needs.find((n) => n.riskType === NEED_TYPES[benefit]);
        return [benefit, found ? found.grossNeed : null];
      }),
    ) as Record<RiskBenefit, number | null>;
    const difference = Object.fromEntries(
      RISK_BENEFITS.map((benefit) => [
        benefit,
        need[benefit] === null ? null : personalTotals[benefit] - need[benefit]!,
      ]),
    ) as Record<RiskBenefit, number | null>;
    needs = { publishedAt: input.riskNeeds.publishedAt, need, difference };
  }

  return {
    client: input.client,
    asAt: input.asAt,
    overview: {
      policies: rows.length,
      providers: new Set(rows.map((row) => row.provider.trim().toLowerCase()).filter(Boolean)).size,
      monthlyPremiums: rows.reduce((sum, row) => sum + (row.premium ?? 0), 0),
      cover: {
        life: personalTotals.life,
        severeIllness: personalTotals.severeIllness,
        disability: personalTotals.disability,
        incomeProtection: personalTotals.incomeProtection,
      },
      businessCover: businessTotals.life,
      retirementSavings,
      investments,
    },
    policies: rows,
    risk: { personal, personalTotals, business, businessTotals, needs },
  };
}
