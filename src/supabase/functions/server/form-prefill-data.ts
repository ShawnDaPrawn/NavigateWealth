/**
 * Loads and normalizes client data sources for form prefill.
 */

import * as kv from './kv_store.tsx';
import { ageOnDate } from '../../../shared/client-profile/age.ts';
import { saToday } from '../../../shared/compliance/calendar.ts';
import { policyRows, prefillPolicyValues } from './form-prefill-policies.ts';

export interface ClientDataSources {
  profile: Record<string, unknown>;
  clientKeys: Record<string, unknown>;
  policiesLegacy: Record<string, unknown>;
  policiesClient: unknown[];
  policyValues?: Record<string, number>;
  intakeInputs: Record<string, unknown>;
}

function flattenProfile(raw: Record<string, unknown>): Record<string, unknown> {
  const personal =
    raw.personalInformation && typeof raw.personalInformation === 'object'
      ? (raw.personalInformation as Record<string, unknown>)
      : {};

  return {
    ...personal,
    ...raw,
    ...Object.fromEntries(Object.entries(raw).filter(([k]) => k !== 'personalInformation')),
  };
}

export function calculateAge(dob: unknown, asOf = saToday()): number {
  return ageOnDate(typeof dob === 'string' ? dob : undefined, asOf) ?? 0;
}

export async function loadClientDataSources(
  clientId: string,
  options?: { intakeInputs?: Record<string, unknown>; requested?: string[] },
): Promise<ClientDataSources> {
  const [personalInfo, clientKeys, policiesLegacy, policiesClientRaw] = await Promise.all([
    kv.get(`user_profile:${clientId}:personal_info`),
    kv.get(`user_profile:${clientId}:client_keys`),
    kv.get(`policies:${clientId}`),
    kv.get(`policies:client:${clientId}`),
  ]);

  const profile = flattenProfile((personalInfo as Record<string, unknown>) || {});

  const policiesClient = policyRows(policiesClientRaw);
  return {
    profile,
    clientKeys: (clientKeys as Record<string, unknown>) || {},
    policiesLegacy: (policiesLegacy as Record<string, unknown>) || {},
    policiesClient,
    policyValues: await prefillPolicyValues(policiesClient, options?.requested ?? []),
    intakeInputs: options?.intakeInputs || {},
  };
}

export function sumPolicyInvestments(
  investments: unknown[],
  predicate: (inv: Record<string, unknown>) => boolean,
  field: 'currentValue' | 'contribution' | 'monthlyContribution',
): number {
  return investments.reduce((sum: number, item) => {
    if (!item || typeof item !== 'object') return sum;
    const inv = item as Record<string, unknown>;
    if (inv.archived || !predicate(inv)) return sum;
    const raw =
      field === 'currentValue'
        ? inv.currentValue
        : (inv[field] ?? inv.monthlyContribution ?? inv.contribution);
    return sum + (parseFloat(String(raw)) || 0);
  }, 0);
}

/** Read the same set of legacy funds for capital and recurring contributions. */
function isRetirementInvestment(inv: Record<string, unknown>): boolean {
  const category = String(inv.category || inv.productCategory || '');
  const name = String(inv.name || inv.productName || '');
  return (
    /retirement|pension|provident|\bra\b/i.test(category) ||
    /retirement/i.test(name) ||
    inv.isDiscretionary === false
  );
}

export function aggregateRetirementCapital(sources: ClientDataSources): number {
  const merged = { ...sources.profile, ...sources.clientKeys };
  const investments = Array.isArray(sources.policiesLegacy.investments)
    ? sources.policiesLegacy.investments
    : [];

  const aggregated = sumPolicyInvestments(investments, isRetirementInvestment, 'currentValue');

  return (
    Number(merged.retirement_fund_value_total) ||
    Number(merged.retirement_fund_value) ||
    aggregated ||
    Number(merged.totalCurrentRetirementCapital) ||
    0
  );
}

export function aggregateRetirementContribution(sources: ClientDataSources): number {
  const merged = { ...sources.profile, ...sources.clientKeys };
  const investments = Array.isArray(sources.policiesLegacy.investments)
    ? sources.policiesLegacy.investments
    : [];

  const aggregated = sumPolicyInvestments(
    investments,
    isRetirementInvestment,
    'monthlyContribution',
  );

  return (
    Number(merged.retirement_total_contribution) ||
    Number(merged.retirement_monthly_contribution) ||
    aggregated ||
    Number(merged.totalMonthlyContribution) ||
    0
  );
}

export function aggregateInvestmentContribution(sources: ClientDataSources): number {
  const investments = Array.isArray(sources.policiesLegacy.investments)
    ? sources.policiesLegacy.investments
    : [];
  return sumPolicyInvestments(
    investments,
    (inv) => inv.isDiscretionary === true,
    'monthlyContribution',
  );
}

export function totalFromLiabilities(profile: Record<string, unknown>): number {
  if (profile.totalLiabilities) return Number(profile.totalLiabilities) || 0;
  const liabilities = profile.liabilities;
  if (!Array.isArray(liabilities)) return 0;
  return liabilities.reduce((sum, item) => {
    const row = item as Record<string, unknown>;
    return sum + (Number(row.outstandingBalance) || 0);
  }, 0);
}

export function totalFromAssets(profile: Record<string, unknown>): number {
  if (profile.totalAssets) return Number(profile.totalAssets) || 0;
  const assets = profile.assets;
  if (!Array.isArray(assets)) return 0;
  return assets.reduce((sum, item) => {
    const row = item as Record<string, unknown>;
    return sum + (Number(row.value) || 0);
  }, 0);
}

function relationship(row: unknown): string {
  return String((row as Record<string, unknown> | null)?.relationship ?? '')
    .trim()
    .toLowerCase();
}

export function familySpouseName(profile: Record<string, unknown>): string | undefined {
  if (!Array.isArray(profile.familyMembers)) return undefined;
  const spouses = profile.familyMembers.filter((row) => relationship(row) === 'spouse');
  if (spouses.length !== 1) return undefined;
  const name = spouses[0].fullName;
  return typeof name === 'string' ? name.trim() || undefined : undefined;
}

export function dependantCount(profile: Record<string, unknown>): number {
  const family = profile.familyMembers;
  if (Array.isArray(family)) {
    return family.filter((fm) => {
      const row = fm as Record<string, unknown>;
      return row?.isFinanciallyDependent || relationship(row) === 'child';
    }).length;
  }
  const dependants = profile.dependants;
  if (Array.isArray(dependants)) {
    return dependants.length;
  }
  return 0;
}

export function childrenDependantCount(profile: Record<string, unknown>): number {
  const family = Array.isArray(profile.familyMembers) ? profile.familyMembers : profile.dependants;
  return Array.isArray(family) ? family.filter((row) => relationship(row) === 'child').length : 0;
}

export function hasSpousePartner(profile: Record<string, unknown>): boolean {
  const marital = String(
    profile.maritalStatus || profile.profile_marital_status || '',
  ).toLowerCase();
  if (marital.includes('married')) return true;
  return Boolean(
    profile.spouseFullName ||
    profile.spouseName ||
    profile.profile_spouse_name ||
    familySpouseName(profile),
  );
}

export function dependantsSummaryText(profile: Record<string, unknown>): string {
  const family = profile.familyMembers;
  if (!Array.isArray(family) || family.length === 0) return '';
  return family
    .map((fm) => {
      const row = fm as Record<string, unknown>;
      const name = row.fullName || row.firstName || row.relationship || 'Dependant';
      const age = row.dateOfBirth ? calculateAge(String(row.dateOfBirth)) : '';
      return age ? `${name} (${age})` : String(name);
    })
    .join(', ');
}

export function existingCoverSummaryText(sources: ClientDataSources): string {
  const keys = sources.clientKeys;
  const parts: string[] = [];
  if (keys.risk_life_cover_total) parts.push(`Life: R${keys.risk_life_cover_total}`);
  if (keys.risk_disability_total) parts.push(`Disability: R${keys.risk_disability_total}`);
  if (keys.risk_severe_illness_total)
    parts.push(`Severe illness: R${keys.risk_severe_illness_total}`);
  return parts.join('; ');
}

export function normalizeMaritalStatusForTax(raw: unknown, regime?: unknown): string {
  const status = normalizeMaritalStatusForEstate(raw, regime);
  if (status === 'married_cop') return 'married_in_community';
  return status.startsWith('married_') ? 'married_out_community' : 'single';
}

/** The profile editor saves a separate regime. A specific status (including
 * legacy combined wording) always takes priority over any stale regime. */
export function normalizeMaritalStatusForEstate(raw: unknown, regime?: unknown): string {
  if (typeof raw !== 'string') return 'single';
  let lower = raw.trim().toLowerCase().replace(/[_-]/g, ' ');
  if (lower === 'married' && typeof regime === 'string') {
    const selected = regime.trim().toLowerCase().replace(/[_-]/g, ' ');
    if (selected === 'community of property') return 'married_cop';
    lower += ' ' + selected;
  }
  if (lower.includes('divorc')) return 'divorced';
  if (lower.includes('widow')) return 'widowed';
  if (lower.includes('customary')) return 'married_customary';
  const married = lower.includes('married') || lower.includes('community') || /\banc\b/.test(lower);
  if (!married) return 'single';
  if (
    lower.includes('out of community') ||
    lower.includes('antenuptial') ||
    /\banc\b/.test(lower)
  ) {
    return 'married_anc';
  }
  if (lower.includes('in community') || /\bcop\b/.test(lower)) return 'married_cop';
  // A plain "Married" is taken as out of community, as the tax normaliser does.
  return 'married_anc';
}

/** Medical FNA's hospital cover options: "100%", "200%" or "Other". */
export function normalizeHospitalTariff(raw: unknown): string {
  const text = String(raw ?? '');
  if (text.includes('200')) return '200%';
  if (text.includes('100')) return '100%';
  return 'Other';
}

/**
 * Medical aid policy schema fields, used when a medical_aid_* client key has
 * not been calculated yet. The first active medical aid policy is the primary
 * one; the premium is the total across all of them.
 */
const MEDICAL_AID_POLICY_FIELDS: Record<string, { field: string; numeric: boolean }> = {
  medical_aid_plan_type: { field: 'ma_2', numeric: false },
  medical_aid_dependents: { field: 'ma_4', numeric: true },
  medical_aid_total_premium: { field: 'ma_6', numeric: true },
  medical_aid_msa: { field: 'ma_8', numeric: true },
  medical_aid_late_joiner_penalty: { field: 'ma_9', numeric: true },
  medical_aid_hospital_tariff: { field: 'ma_10', numeric: false },
};

function parseRandAmount(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isNaN(value) ? undefined : value;
  if (typeof value !== 'string') return undefined;
  const parsed = parseFloat(value.replace(/[R,\s]/g, ''));
  return Number.isNaN(parsed) ? undefined : parsed;
}

export function medicalAidValueFromPolicies(
  sources: ClientDataSources,
  canonicalKey: string,
): unknown {
  const spec = MEDICAL_AID_POLICY_FIELDS[canonicalKey];
  if (!spec) return undefined;
  const policies = sources.policiesClient
    .map((p) => p as Record<string, unknown>)
    .filter((p) => p.categoryId === 'medical_aid' && !p.archived)
    .map((p) => (p.data && typeof p.data === 'object' ? (p.data as Record<string, unknown>) : {}));
  if (policies.length === 0) return undefined;

  if (canonicalKey === 'medical_aid_total_premium') {
    const total = policies.reduce((sum, data) => sum + (parseRandAmount(data[spec.field]) ?? 0), 0);
    return total > 0 ? total : undefined;
  }
  const raw = policies[0][spec.field];
  if (isEmptyValue(raw)) return undefined;
  return spec.numeric ? parseRandAmount(raw) : raw;
}

export function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object' && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

export function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string' && value.trim() === '') return true;
  if (typeof value === 'number' && Number.isNaN(value)) return true;
  return false;
}

export function valuesConflict(current: unknown, proposed: unknown): boolean {
  if (isEmptyValue(current)) return false;
  return String(current) !== String(proposed);
}
