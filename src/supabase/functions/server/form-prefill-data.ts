/**
 * Loads and normalizes client data sources for form prefill.
 */

import * as kv from './kv_store.tsx';
import { readClientFile } from './repositories/client-file-repository.ts';

export interface ClientDataSources {
  profile: Record<string, unknown>;
  clientKeys: Record<string, unknown>;
  policiesLegacy: Record<string, unknown>;
  policiesClient: unknown[];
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

export function calculateAge(dob: unknown, today = new Date()): number {
  if (!dob || typeof dob !== 'string') return 0;
  const birthDate = new Date(dob);
  if (Number.isNaN(birthDate.getTime())) return 0;
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

export async function loadClientDataSources(
  clientId: string,
  options?: { intakeInputs?: Record<string, unknown> },
): Promise<ClientDataSources> {
  const [personalInfo, clientKeys, policiesLegacy, policiesClientRaw] = await Promise.all([
    readClientFile(clientId),
    kv.get(`user_profile:${clientId}:client_keys`),
    kv.get(`policies:${clientId}`),
    kv.get(`policies:client:${clientId}`),
  ]);

  const profile = flattenProfile(personalInfo || {});

  return {
    profile,
    clientKeys: (clientKeys as Record<string, unknown>) || {},
    policiesLegacy: (policiesLegacy as Record<string, unknown>) || {},
    policiesClient: Array.isArray(policiesClientRaw) ? policiesClientRaw : [],
    intakeInputs: options?.intakeInputs || {},
  };
}

export function sumPolicyInvestments(
  investments: unknown[],
  predicate: (inv: Record<string, unknown>) => boolean,
  field: 'currentValue' | 'contribution' | 'monthlyContribution',
): number {
  return investments.reduce((sum: number, item) => {
    const inv = item as Record<string, unknown>;
    if (!predicate(inv)) return sum;
    const raw = inv[field] ?? inv.monthlyContribution ?? inv.contribution ?? 0;
    return sum + (parseFloat(String(raw)) || 0);
  }, 0);
}

export function aggregateRetirementCapital(sources: ClientDataSources): number {
  const merged = { ...sources.profile, ...sources.clientKeys };
  const investments = Array.isArray(sources.policiesLegacy.investments)
    ? sources.policiesLegacy.investments
    : [];

  const aggregated = sumPolicyInvestments(
    investments,
    (inv) => {
      const name = String(inv.name || inv.productName || '').toLowerCase();
      const category = String(inv.category || inv.productCategory || '').toLowerCase();
      return (
        category.includes('retirement') ||
        category.includes('pension') ||
        category.includes('provident') ||
        category.includes('ra') ||
        name.includes('retirement') ||
        inv.isDiscretionary === false
      );
    },
    'currentValue',
  );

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
    (inv) => {
      const category = String(inv.category || inv.productCategory || '').toLowerCase();
      return category.includes('retirement') || inv.isDiscretionary === false;
    },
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

/** The profile screens save "child"; older records and imports hold "Child". */
function isChild(row: Record<string, unknown>): boolean {
  return String(row.relationship ?? '').toLowerCase() === 'child';
}

/**
 * Anyone marked as financially dependent, and any child not known to be grown
 * up. A grown child only counts when marked: each dependant adds to the
 * medical tax credit.
 */
export function isDependant(row: Record<string, unknown>): boolean {
  if (row.isFinanciallyDependent) return true;
  return isChild(row) && (!row.dateOfBirth || calculateAge(row.dateOfBirth) < 18);
}

export function dependantCount(profile: Record<string, unknown>): number {
  const family = profile.familyMembers;
  if (Array.isArray(family)) {
    return family.filter((fm) => isDependant(fm as Record<string, unknown>)).length;
  }
  const dependants = profile.dependants;
  if (Array.isArray(dependants)) {
    return dependants.length;
  }
  return 0;
}

export function childrenDependantCount(profile: Record<string, unknown>): number {
  const family = profile.familyMembers;
  if (Array.isArray(family)) {
    return family.filter((fm) => {
      const row = fm as Record<string, unknown>;
      return isChild(row) && isDependant(row);
    }).length;
  }
  const dependants = profile.dependants;
  if (Array.isArray(dependants)) {
    return dependants.filter((d) => isChild(d as Record<string, unknown>)).length;
  }
  return 0;
}

export function hasSpousePartner(profile: Record<string, unknown>): boolean {
  const marital = String(
    profile.maritalStatus || profile.profile_marital_status || '',
  ).toLowerCase();
  if (marital.includes('married')) return true;
  return Boolean(profile.spouseFullName || profile.spouseName || profile.profile_spouse_name);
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

/**
 * A plain "Married" with the profile's marital regime beside it: the profile
 * keeps the two in separate fields. The regime left behind on a client who is
 * no longer married is ignored, as the profile screens hide it.
 */
export function withMaritalRegime(status: unknown, regime: unknown): unknown {
  const married = typeof status === 'string' && status.trim().toLowerCase() === 'married';
  return married && typeof regime === 'string' ? `${status} ${regime}` : status;
}

/** Tax Planning's marital status options. */
export function normalizeMaritalStatusForTax(raw: unknown): string {
  const status = normalizeMaritalStatusForEstate(raw);
  if (status === 'married_cop') return 'married_in_community';
  return status.startsWith('married') ? 'married_out_community' : 'single';
}

/** Estate Planning's marital status options. */
export function normalizeMaritalStatusForEstate(raw: unknown): string {
  if (typeof raw !== 'string') return 'single';
  // Accepts profile wording ("Married", "In Community of Property",
  // "community-of-property") and intake values ("married_in_community") alike.
  const lower = raw.toLowerCase().replace(/[_-]/g, ' ');
  if (lower.includes('divorc')) return 'divorced';
  if (lower.includes('widow')) return 'widowed';
  if (lower.includes('customary')) return 'married_customary';
  const married = lower.includes('married') || lower.includes('community') || /\banc\b/.test(lower);
  if (!married) return 'single';
  if (/\bout\b|antenuptial|\banc\b/.test(lower)) return 'married_anc';
  if (/\bcommunity\b|\bcop\b/.test(lower)) return 'married_cop';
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
