/**
 * Estate Planning FNA — the client's records as estate inputs.
 *
 * The estate auto-populate route used to read `asset:{clientId}:*`,
 * `liability:{clientId}:*` and `policy:{clientId}:*`. Nothing in the
 * platform writes those keys (production holds none), so every estate FNA
 * opened with no assets, liabilities or life policies. The records live in
 * two places, and this module reads them from there:
 *
 *   - `user_profile:{clientId}:personal_info` → `assets` and `liabilities`,
 *     captured in the client's Assets & liabilities section;
 *   - `policies:client:{clientId}` → the policy register (Policy details):
 *     retirement funds and investments become assets, risk cover becomes
 *     life policies.
 *
 * The mapping functions are pure so they can be tested without the store.
 */

import { ageOnDate } from '../../../shared/client-profile/age.ts';
import { saToday } from '../../../shared/compliance/calendar.ts';
import { BENEFICIARY_TABLE_TYPE, parseBeneficiaries } from '../../../shared/beneficiaries.ts';
import { isBusinessPurpose, isPurposeField } from '../../../shared/policyPurpose.ts';
import { toAmount } from './book-insights-core.ts';
import { loadSchemaFields } from './book-insights-service.ts';
import type { SchemaField } from './integrations-types.ts';
import { createKvRepository } from './repositories/kv-repository.ts';
import { clientProfileId, clientProfiles } from './repositories/client-adviser-repository.ts';

type Row = Record<string, unknown>;

export interface EstateRecordAsset {
  id: string;
  type: 'property' | 'financial' | 'business' | 'personal' | 'retirement';
  subType: string;
  description: string;
  currentValue: number;
  ownership: 'sole' | 'joint' | 'trust' | 'company';
  ownershipPercentage: number;
  location: 'south_africa' | 'offshore';
  liquidity: 'liquid' | 'semi_liquid' | 'illiquid';
  includeInEstate: boolean;
  purchasePrice?: number;
  unrealisedGain?: number;
  bondedAmount?: number;
  hasBuyAndSellAgreement?: boolean;
  buyAndSellFunded?: boolean;
  beneficiaryNominated?: boolean;
  beneficiaryDetails?: string;
}

export interface EstateRecordLiability {
  id: string;
  type:
    | 'home_loan'
    | 'vehicle_finance'
    | 'personal_loan'
    | 'credit_card'
    | 'business_debt'
    | 'tax_liability'
    | 'other';
  description: string;
  outstandingBalance: number;
  securedAgainst: string;
  lifeCoverCeded: boolean;
  creditorName: string;
}

export interface EstateRecordLifePolicy {
  id: string;
  policyType: 'life_cover' | 'group_life' | 'funeral';
  sumAssured: number;
  ownership: 'client';
  beneficiaryType: 'estate' | 'nominated' | 'spouse';
  beneficiaries: { name: string; relationship: string; percentage: number }[];
  cededTo: string;
  payableToEstate: boolean;
  isBuyAndSellPolicy: boolean;
}

export interface EstateClientRecords {
  dependants: { name: string; age: number; relationship: string; specialNeeds: boolean }[];
  assets: EstateRecordAsset[];
  liabilities: EstateRecordLiability[];
  lifePolicies: EstateRecordLifePolicy[];
}

// ── helpers ────────────────────────────────────────────────────────────────

function isRow(value: unknown): value is Row {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function amount(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  return 0;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// Prefer a configured field, including a recorded zero. A policy can contain
// both the current and a legacy field for the same amount. Count it once.
function policyAmount(
  data: Row,
  fields: readonly SchemaField[],
  keys: string[],
  legacyIds: string[],
): number {
  for (const field of fields) {
    if (!field.keyId || !keys.includes(field.keyId)) continue;
    const value = data[field.id];
    if (value != null && value !== '') return toAmount(value);
  }
  for (const key of [...keys, ...legacyIds]) {
    if (fields.some((field) => field.id === key && field.keyId && !keys.includes(field.keyId)))
      continue;
    const value = toAmount(data[key]);
    if (value > 0) return value;
  }
  return 0;
}

function firstText(data: Row, keys: string[]): string {
  for (const key of keys) {
    const t = text(data[key]);
    if (t) return t;
  }
  return '';
}

function liquidityOf(
  type: EstateRecordAsset['type'],
  subType: string,
): EstateRecordAsset['liquidity'] {
  if (type === 'financial') return subType === 'endowment' ? 'semi_liquid' : 'liquid';
  if (type === 'retirement') return 'semi_liquid';
  return 'illiquid';
}

// ── profile assets and liabilities ─────────────────────────────────────────

/** The Assets & liabilities "Asset type" options, as estate asset kinds. */
const PROFILE_ASSET_KIND: Record<string, [EstateRecordAsset['type'], string]> = {
  Property: ['property', 'primary_residence'],
  Vehicle: ['personal', 'vehicle'],
  Investment: ['financial', 'unit_trust'],
  Cash: ['financial', 'cash'],
  'Retirement Savings': ['retirement', 'ra'],
  'Business Interest': ['business', 'private_company_shares'],
  Collectibles: ['personal', 'art'],
  Other: ['personal', 'other'],
};

const PROFILE_OWNERSHIP: Record<string, EstateRecordAsset['ownership']> = {
  Sole: 'sole',
  Joint: 'joint',
  Trust: 'trust',
  Company: 'company',
};

export function estateAssetsFromProfile(rows: unknown): EstateRecordAsset[] {
  if (!Array.isArray(rows)) return [];
  let properties = 0;
  const assets: EstateRecordAsset[] = [];
  rows.forEach((row, index) => {
    if (!isRow(row)) return;
    const currentValue = amount(row.value);
    const name = text(row.name) || text(row.description);
    if (!name && currentValue === 0) return;

    const [type, defaultSubType] = PROFILE_ASSET_KIND[text(row.type)] ?? ['personal', 'other'];
    const ownership = PROFILE_OWNERSHIP[text(row.ownershipType)] ?? 'sole';
    const includeInEstate = ownership !== 'trust' && ownership !== 'company';
    // Only the first eligible property is treated as the client's home.
    let subType = defaultSubType;
    if (type === 'property')
      subType = includeInEstate && properties++ === 0 ? 'primary_residence' : 'rental';

    assets.push({
      id: text(row.id) || `profile-asset-${index + 1}`,
      type,
      subType,
      description: name || `Asset ${index + 1}`,
      currentValue,
      ownership,
      ownershipPercentage: ownership === 'joint' ? 50 : 100,
      location: 'south_africa',
      liquidity: liquidityOf(type, subType),
      // Assets held in a trust or company are not the client's to bequeath.
      includeInEstate,
      // Base cost from Assets & liabilities, where captured; the calculator
      // takes the gain as value less base cost.
      purchasePrice: amount(row.purchasePrice),
      unrealisedGain: 0,
      bondedAmount: 0,
      hasBuyAndSellAgreement: false,
      buyAndSellFunded: false,
      beneficiaryNominated: false,
      beneficiaryDetails: '',
    });
  });
  return assets;
}

/** The Assets & liabilities "Liability type" options, as estate liability kinds. */
const PROFILE_LIABILITY_TYPE: Record<string, EstateRecordLiability['type']> = {
  'Home Loan': 'home_loan',
  'Vehicle Finance': 'vehicle_finance',
  'Credit Card': 'credit_card',
  'Personal Loan': 'personal_loan',
  'Student Loan': 'personal_loan',
  Other: 'other',
};

export function estateLiabilitiesFromProfile(rows: unknown): EstateRecordLiability[] {
  if (!Array.isArray(rows)) return [];
  const liabilities: EstateRecordLiability[] = [];
  rows.forEach((row, index) => {
    if (!isRow(row)) return;
    const outstandingBalance = amount(row.outstandingBalance);
    const name = text(row.name) || text(row.description);
    if (!name && outstandingBalance === 0) return;
    liabilities.push({
      id: text(row.id) || `profile-liability-${index + 1}`,
      type: PROFILE_LIABILITY_TYPE[text(row.type)] ?? 'other',
      description: name || `Liability ${index + 1}`,
      outstandingBalance,
      securedAgainst: '',
      lifeCoverCeded: false,
      creditorName: text(row.provider),
    });
  });
  return liabilities;
}

// ── the policy register ────────────────────────────────────────────────────

/**
 * `policies:client:{id}` is a flat array, or on older records an object
 * holding one (`policies`, `value`) or arrays keyed by category — the same
 * unwrapping client-portal-service does.
 */
export function unwrapPolicyRegister(stored: unknown): Row[] {
  let list: unknown[] = [];
  if (Array.isArray(stored)) list = stored;
  else if (isRow(stored)) {
    if (Array.isArray(stored.policies)) list = stored.policies;
    else if (Array.isArray(stored.value)) list = stored.value;
    else {
      const values = Object.values(stored);
      if (values.length > 0 && values.every(Array.isArray)) list = values.flat();
    }
  }
  return list.filter(isRow);
}

const RETIREMENT_CATEGORIES = new Set([
  'retirement_planning',
  'retirement_pre',
  'retirement_post',
  'employee_benefits_retirement',
]);
const INVESTMENT_CATEGORIES = new Set([
  'investments',
  'investments_voluntary',
  'investments_guaranteed',
]);

function retirementSubType(productType: string): string {
  const t = productType.toLowerCase();
  if (t.includes('pension')) return 'pension';
  if (t.includes('provident')) return 'provident';
  if (t.includes('preserv')) return 'preservation';
  return 'ra';
}

function categoryOf(policy: Row): string {
  return text(policy.categoryId) || text(policy.category);
}

function lifePolicy(
  id: string,
  data: Row,
  fields: readonly SchemaField[],
  groupLife: boolean,
): EstateRecordLifePolicy | null {
  const sumAssured = groupLife
    ? policyAmount(data, fields, ['eb_group_life_cover'], ['eb_risk_4'])
    : policyAmount(data, fields, ['risk_life_cover'], ['rp_2']);
  if (sumAssured <= 0) return null;

  const beneficiaryField = fields.find((field) => field.type === BENEFICIARY_TABLE_TYPE);
  const nominations = parseBeneficiaries(
    (beneficiaryField && data[beneficiaryField.id]) ??
      data[groupLife ? 'eb_risk_beneficiaries' : 'rp_beneficiaries'],
  );
  const { rows } = nominations;
  const sole = rows.length === 1 && rows[0].share === 100 ? rows[0] : undefined;
  const estateNamed =
    /^estate$/i.test(sole?.name ?? nominations.text) || /^estate$/i.test(sole?.relationship ?? '');
  const purposeField = fields.find(isPurposeField);
  const purpose =
    (purposeField && data[purposeField.id]) ?? data.risk_policy_purpose ?? data.rp_purpose;
  // Business assurance usually pays a business, creditor or partner. There
  // is no personal benefit to model unless the estate is explicitly named.
  if (!groupLife && isBusinessPurpose(purpose) && !estateNamed) return null;

  // Keep the historical personal policy default only in the absence of a
  // nomination. Even a legacy free-text nomination rules out assuming cash.
  const payableToEstate = !groupLife && (estateNamed || (!rows.length && !nominations.text));
  const spouse = !groupLife && /^spouse$/i.test(sole?.relationship ?? '');
  const beneficiaries = rows.flatMap(({ name, relationship, share }) =>
    name && share != null && share >= 0 && share <= 100
      ? [{ name, relationship: relationship || 'Not recorded', percentage: share }]
      : [],
  );
  return {
    id: `policy-life:${id}`,
    policyType: groupLife ? 'group_life' : 'life_cover',
    sumAssured,
    ownership: 'client',
    beneficiaryType: payableToEstate ? 'estate' : spouse ? 'spouse' : 'nominated',
    beneficiaries,
    cededTo: '',
    payableToEstate,
    isBuyAndSellPolicy: false,
  };
}

/**
 * Retirement funds and investments from the policy register as assets, and
 * risk cover as life policies. A policy with no value or cover is skipped,
 * as is an archived one.
 */
export function estateRecordsFromPolicies(
  register: Row[],
  fieldsByCategory: ReadonlyMap<string, readonly SchemaField[]> = new Map(),
): Pick<EstateClientRecords, 'assets' | 'lifePolicies'> {
  const assets: EstateRecordAsset[] = [];
  const lifePolicies: EstateRecordLifePolicy[] = [];

  for (const policy of register) {
    if (policy.archived === true) continue;
    const data = isRow(policy.data) ? policy.data : null;
    if (!data) continue;
    const id = text(policy.id) || `${assets.length + lifePolicies.length + 1}`;
    const category = categoryOf(policy);
    const fields = fieldsByCategory.get(category) ?? [];
    const provider = text(policy.providerName);

    if (RETIREMENT_CATEGORIES.has(category)) {
      // A fixed (guaranteed life) annuity is not here: it holds no capital.
      const currentValue = policyAmount(
        data,
        fields,
        [
          'retirement_fund_value',
          'retirement_current_value',
          'post_retirement_capital_value',
          'eb_pension_fund_value',
          'eb_provident_fund_value',
        ],
        ['ret_3', 'ret_pre_3', 'ret_post_3', 'eb_ret_4'],
      );
      if (currentValue <= 0) continue;
      const productType = firstText(data, [
        ...fields.filter((f) => f.keyId === 'retirement_fund_type').map((f) => f.id),
        'retirement_fund_type',
        'ret_2',
        'ret_pre_2',
        'ret_post_2',
        'eb_ret_3',
      ]);
      const subType = retirementSubType(productType);
      assets.push({
        id: `policy-asset:${id}`,
        type: 'retirement',
        subType,
        description: [provider, productType || 'Retirement fund'].filter(Boolean).join(' '),
        currentValue,
        ownership: 'sole',
        ownershipPercentage: 100,
        location: 'south_africa',
        liquidity: liquidityOf('retirement', subType),
        includeInEstate: true,
        beneficiaryNominated: false,
        beneficiaryDetails: '',
      });
      continue;
    }

    if (INVESTMENT_CATEGORIES.has(category)) {
      const currentValue = policyAmount(
        data,
        fields,
        ['invest_current_value', 'invest_guaranteed_capital'],
        ['inv_3', 'inv_vol_3', 'inv_gua_3'],
      );
      if (currentValue <= 0) continue;
      const productType = firstText(data, [
        ...fields.filter((f) => f.keyId === 'invest_product_type').map((f) => f.id),
        'invest_product_type',
        'inv_2',
        'inv_vol_2',
        'inv_gua_2',
      ]);
      const subType = productType.toLowerCase().includes('endowment') ? 'endowment' : 'unit_trust';
      assets.push({
        id: `policy-asset:${id}`,
        type: 'financial',
        subType,
        description: [provider, productType || 'Investment'].filter(Boolean).join(' '),
        currentValue,
        ownership: 'sole',
        ownershipPercentage: 100,
        location: 'south_africa',
        liquidity: liquidityOf('financial', subType),
        includeInEstate: true,
      });
      continue;
    }

    if (category === 'risk_planning' || category === 'employee_benefits_risk') {
      const cover = lifePolicy(id, data, fields, category === 'employee_benefits_risk');
      if (cover) lifePolicies.push(cover);
    }
  }

  return { assets, lifePolicies };
}

// ── loading ────────────────────────────────────────────────────────────────

const policyRegisters = createKvRepository<unknown>('policies:client:');

/** Financial dependence and explicit estate inclusion are independent flags.
 * Never turn a missing or invalid birth date into age zero. */
export function estateDependantsFromProfile(
  family: unknown,
  today = saToday(),
): EstateClientRecords['dependants'] {
  if (!Array.isArray(family)) return [];
  return family.filter(isRow).flatMap((row) => {
    if (row.isFinanciallyDependent !== true && row.isIncludedInEstatePlanning !== true) return [];
    const relationship = text(row.relationship);
    const name =
      text(row.fullName) || [text(row.firstName), text(row.lastName)].filter(Boolean).join(' ');
    const age = ageOnDate(text(row.dateOfBirth), today);
    if (!name || !relationship || age == null || age > 120) return [];
    return [{ name, age, relationship, specialNeeds: row.specialNeeds === true }];
  });
}

interface ProfileBalanceSheet {
  familyMembers?: unknown;
  personalInformation?: { familyMembers?: unknown };
  assets?: unknown;
  liabilities?: unknown;
  [key: string]: unknown;
}

/** The client's assets, liabilities and life policies, ready for the estate FNA. */
export async function loadEstateClientRecords(clientId: string): Promise<EstateClientRecords> {
  const [profile, register] = await Promise.all([
    clientProfiles.get(clientProfileId(clientId)) as Promise<ProfileBalanceSheet | null>,
    policyRegisters.get(clientId),
  ]);
  const policies = unwrapPolicyRegister(register).filter((policy) => policy.archived !== true);
  const fields = await loadSchemaFields(policies.map(categoryOf));
  const fromPolicies = estateRecordsFromPolicies(policies, fields);
  return {
    dependants: estateDependantsFromProfile(
      profile?.familyMembers ?? profile?.personalInformation?.familyMembers,
    ),
    assets: [...estateAssetsFromProfile(profile?.assets), ...fromPolicies.assets],
    liabilities: estateLiabilitiesFromProfile(profile?.liabilities),
    lifePolicies: fromPolicies.lifePolicies,
  };
}
