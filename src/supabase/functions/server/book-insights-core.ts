/**
 * Book insights — the arithmetic.
 *
 * Turns the people on the book and their policies into figures: assets under
 * management, life cover, disability cover and the rest, in total and broken
 * down by who the people are (age, gender, province, and so on).
 *
 * Pure on purpose. Nothing here reads a store, so the whole of the reasoning
 * that decides what a "total" is can be tested with plain objects, and the two
 * callers — the Reporting page and Vasco's `get_book_stats` tool — cannot
 * disagree about a number because they share this one calculation.
 *
 * WHAT COUNTS
 * -----------
 * A person is on the book unless their account is deleted, suspended or
 * closed. They are a `client` once their application is approved and an
 * `applicant` before that. Archived policies are ignored.
 *
 * A policy's figures are read through its product schema: the stored data is
 * keyed by field id (`rp_2`), the schema maps that to a product key
 * (`risk_life_cover`), and the measures below are sums of product keys. This
 * is the same route `computeClientTotals` takes for a single client.
 */

import { ageOnDate } from '../../../shared/client-profile/age.ts';
import { saToday } from '../../../shared/compliance/calendar.ts';
import { recurringInvestmentContribution } from '../../../shared/budget/knownBudgetExpenses.ts';
import { isBusinessCover } from '../../../shared/policyPurpose.ts';
import type { KvPolicy, SchemaField } from './integrations-types.ts';

// ============================================================================
// VOCABULARY
// ============================================================================

export const BOOK_MEASURES = [
  'assetsUnderManagement',
  'retirementAssets',
  'investmentAssets',
  'lifeCover',
  'disabilityCover',
  'severeIllnessCover',
  'incomeProtection',
  'monthlyPremiums',
  'monthlyContributions',
] as const;

export type BookMeasure = (typeof BOOK_MEASURES)[number];

export const BOOK_MEASURE_LABELS: Record<BookMeasure, string> = {
  assetsUnderManagement: 'Assets under management',
  retirementAssets: 'Retirement assets',
  investmentAssets: 'Investment assets',
  lifeCover: 'Life cover',
  disabilityCover: 'Disability cover (lump sum)',
  severeIllnessCover: 'Severe illness cover',
  incomeProtection: 'Income protection (monthly benefit)',
  monthlyPremiums: 'Monthly premiums',
  monthlyContributions: 'Monthly contributions',
};

export const BOOK_DIMENSIONS = [
  'ageBand',
  'gender',
  'maritalStatus',
  'province',
  'employmentStatus',
  'incomeBand',
  'relationship',
  'adviser',
] as const;

export type BookDimension = (typeof BOOK_DIMENSIONS)[number];

export const BOOK_DIMENSION_LABELS: Record<BookDimension, string> = {
  ageBand: 'Age',
  gender: 'Gender',
  maritalStatus: 'Marital status',
  province: 'Province',
  employmentStatus: 'Employment',
  incomeBand: 'Monthly income',
  relationship: 'Relationship',
  adviser: 'Adviser',
};

export type BookScope = 'all' | 'clients' | 'applicants';

/** The value a person gets on a dimension when their record does not say. */
export const NOT_RECORDED = 'Not recorded';

// ============================================================================
// POLICIES → PRODUCT KEYS
// ============================================================================

/**
 * Field ids of the retired parent schemas, mapped to the product key they
 * always carried. Older policies still store these ids. Kept in step with
 * `LEGACY_PARENT_FIELD_KEY_IDS` in integrations-derive.ts.
 */
const LEGACY_FIELD_KEYS: Record<string, string> = {
  ret_3: 'retirement_fund_value',
  ret_6: 'retirement_monthly_contribution',
  inv_3: 'invest_current_value',
  inv_6: 'invest_monthly_contribution',
};

/** A stored amount as a number. Tolerates "R 1 250 000,50" and "1,250,000". */
export function toAmount(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  let text = value.replace(/[^\d.,-]/g, '');
  if (!text) return 0;
  // A lone comma followed by one or two digits is a decimal comma.
  if (/,\d{1,2}$/.test(text) && !text.includes('.')) text = text.replace(',', '.');
  const parsed = Number(text.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** One policy's amounts, keyed by product key instead of schema field id. */
export function policyAmountsByKey(
  policy: Pick<KvPolicy, 'data'>,
  fields: readonly SchemaField[],
): Record<string, number> {
  const amounts: Record<string, number> = {};
  const data = policy.data && typeof policy.data === 'object' ? policy.data : {};
  const byId = new Map(fields.map((field) => [field.id, field]));

  for (const [fieldId, raw] of Object.entries(data)) {
    const keyId = byId.get(fieldId)?.keyId;
    if (!keyId) continue;
    const amount = toAmount(raw);
    if (amount > 0) amounts[keyId] = (amounts[keyId] ?? 0) + amount;
  }
  // An old parent field id only counts where the current schema gave nothing.
  for (const [fieldId, raw] of Object.entries(data)) {
    if (byId.has(fieldId)) continue;
    const keyId = LEGACY_FIELD_KEYS[fieldId];
    if (!keyId || amounts[keyId]) continue;
    const amount = toAmount(raw);
    if (amount > 0) amounts[keyId] = amount;
  }
  return amounts;
}

const RISK = new Set(['risk_planning']);
const RETIREMENT = new Set(['retirement_planning', 'retirement_pre', 'retirement_post']);
const INVESTMENT = new Set(['investments', 'investments_voluntary', 'investments_guaranteed']);
const EMPLOYEE_BENEFITS = new Set([
  'employee_benefits',
  'employee_benefits_risk',
  'employee_benefits_retirement',
]);

/** The first of `keys` that holds a positive amount. */
function firstOf(amounts: Record<string, number>, keys: readonly string[]): number {
  for (const key of keys) {
    if (amounts[key] > 0) return amounts[key];
  }
  return 0;
}

function emptyMeasures(): Record<BookMeasure, number> {
  return Object.fromEntries(BOOK_MEASURES.map((m) => [m, 0])) as Record<BookMeasure, number>;
}

/**
 * One person's measures from their policies.
 *
 * Assets under management are the retirement and investment values the
 * practice looks after: a retirement fund value (or living-annuity capital)
 * plus an investment's current value. Cover amounts are not assets and are
 * reported on their own.
 *
 * Employee benefits count: group life, disability and income protection go to
 * the cover measures, and an employer fund's value to retirement assets (and
 * so to assets under management).
 */
export function measuresFromPolicies(
  policies: readonly KvPolicy[],
  fieldsByCategory: ReadonlyMap<string, readonly SchemaField[]>,
): Record<BookMeasure, number> {
  return summarisePolicies(policies, fieldsByCategory).measures;
}

/** Preserve the whole book for reporting. Family screens use only personal and group benefits. */
function summarisePolicies(
  policies: readonly KvPolicy[],
  fieldsByCategory: ReadonlyMap<string, readonly SchemaField[]>,
) {
  const measures = emptyMeasures();
  const personalCover = { lifeCover: 0, disabilityCover: 0, incomeProtection: 0 };
  let hasRetirementFund = false;

  for (const policy of policies) {
    if (!policy || policy.archived) continue;
    const fields = fieldsByCategory.get(policy.categoryId) ?? [];
    const amounts = policyAmountsByKey(policy, fields);

    if (RISK.has(policy.categoryId)) {
      const life = amounts.risk_life_cover ?? 0;
      const disability = amounts.risk_disability ?? 0;
      const income = (amounts.risk_temporary_icb ?? 0) + (amounts.risk_permanent_icb ?? 0);
      measures.lifeCover += life;
      measures.disabilityCover += disability;
      measures.severeIllnessCover += amounts.risk_severe_illness ?? 0;
      measures.incomeProtection += income;
      if (!isBusinessCover(policy, fields)) {
        personalCover.lifeCover += life;
        personalCover.disabilityCover += disability;
        personalCover.incomeProtection += income;
      }
      measures.monthlyPremiums += amounts.risk_monthly_premium ?? 0;
    } else if (RETIREMENT.has(policy.categoryId)) {
      hasRetirementFund = true;
      measures.retirementAssets += firstOf(amounts, [
        'retirement_fund_value',
        'retirement_current_value',
        'post_retirement_capital_value',
      ]);
      measures.monthlyContributions += amounts.retirement_monthly_contribution ?? 0;
    } else if (INVESTMENT.has(policy.categoryId)) {
      const value = firstOf(amounts, ['invest_current_value', 'invest_guaranteed_capital']);
      measures.investmentAssets += value;
      measures.monthlyContributions += recurringInvestmentContribution(
        amounts.invest_monthly_contribution ?? 0,
        value,
      );
    } else if (EMPLOYEE_BENEFITS.has(policy.categoryId)) {
      // Cover and a fund held through an employer are still the client's cover
      // and the client's retirement money. Leaving them out would report a
      // person with group life cover as having none.
      measures.lifeCover += amounts.eb_group_life_cover ?? 0;
      measures.disabilityCover += amounts.eb_group_disability ?? 0;
      measures.incomeProtection += amounts.eb_group_ip_monthly ?? 0;
      personalCover.lifeCover += amounts.eb_group_life_cover ?? 0;
      personalCover.disabilityCover += amounts.eb_group_disability ?? 0;
      personalCover.incomeProtection += amounts.eb_group_ip_monthly ?? 0;
      const fundValue =
        (amounts.eb_pension_fund_value ?? 0) + (amounts.eb_provident_fund_value ?? 0);
      const contributions =
        (amounts.eb_retirement_contribution_employee ?? 0) +
        (amounts.eb_retirement_contribution_employer ?? 0);
      // Fund value is optional. A group risk policy on its own says nothing about a pension.
      if (
        policy.categoryId === 'employee_benefits_retirement' ||
        fundValue > 0 ||
        contributions > 0
      )
        hasRetirementFund = true;
      measures.retirementAssets += fundValue;
      measures.monthlyPremiums +=
        (amounts.eb_monthly_premium ?? 0) + (amounts.eb_risk_monthly_premium ?? 0);
      measures.monthlyContributions += contributions;
    } else if (policy.categoryId === 'medical_aid') {
      measures.monthlyPremiums += amounts.medical_aid_monthly_premium ?? 0;
    }
  }

  measures.assetsUnderManagement = measures.retirementAssets + measures.investmentAssets;
  return { measures, personalCover, hasRetirementFund };
}

// ============================================================================
// PEOPLE → DIMENSIONS
// ============================================================================

type Profile = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

/**
 * A profile field, wherever it is kept. Most records are flat; those created
 * by the sign-up application nest the same fields under `personalInformation`.
 */
function field(profile: Profile, name: string): string {
  const flat = text(profile[name]);
  if (flat) return flat;
  const nested = profile.personalInformation;
  return nested && typeof nested === 'object' ? text((nested as Profile)[name]) : '';
}

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export function normaliseGender(value: string): string {
  const v = value.toLowerCase();
  if (!v) return NOT_RECORDED;
  if (v === 'm' || v === 'male') return 'Male';
  if (v === 'f' || v === 'female') return 'Female';
  return 'Other';
}

export function normaliseMaritalStatus(value: string): string {
  const v = value.toLowerCase();
  if (!v) return NOT_RECORDED;
  // Before "married": "unmarried" and "never married" both contain it.
  if (v.includes('unmarried') || v.includes('single') || v.includes('never')) return 'Single';
  if (v.includes('married')) return 'Married';
  if (v.includes('divorc') || v.includes('separat')) return 'Divorced';
  if (v.includes('widow')) return 'Widowed';
  if (v.includes('partner') || v.includes('cohabit') || v.includes('engaged'))
    return 'Life partner';
  return titleCase(value);
}

const PROVINCES: Record<string, string> = {
  gauteng: 'Gauteng',
  gp: 'Gauteng',
  westerncape: 'Western Cape',
  wc: 'Western Cape',
  kwazulunatal: 'KwaZulu-Natal',
  kzn: 'KwaZulu-Natal',
  easterncape: 'Eastern Cape',
  ec: 'Eastern Cape',
  freestate: 'Free State',
  fs: 'Free State',
  limpopo: 'Limpopo',
  mpumalanga: 'Mpumalanga',
  northerncape: 'Northern Cape',
  nc: 'Northern Cape',
  northwest: 'North West',
  nw: 'North West',
};

export function normaliseProvince(value: string): string {
  const token = value.toLowerCase().replace(/[^a-z]/g, '');
  if (!token) return NOT_RECORDED;
  return PROVINCES[token] ?? 'Outside South Africa';
}

export function normaliseEmployment(value: string): string {
  const v = value.toLowerCase().replace(/[^a-z]/g, '');
  if (!v) return NOT_RECORDED;
  if (v.startsWith('self') || v.includes('business') || v.includes('contract'))
    return 'Self-employed';
  if (v.startsWith('unemploy')) return 'Unemployed';
  if (v.startsWith('employ') || v.includes('fulltime') || v.includes('parttime')) return 'Employed';
  if (v.startsWith('retire')) return 'Retired';
  if (v.startsWith('student')) return 'Student';
  return titleCase(value);
}

/** Bands are listed youngest first; the order is the order they are shown in. */
export const AGE_BANDS = ['Under 25', '25–34', '35–44', '45–54', '55–64', '65 and over'] as const;

export function ageBand(age: number | null): string {
  if (age === null) return NOT_RECORDED;
  if (age < 25) return AGE_BANDS[0];
  if (age < 35) return AGE_BANDS[1];
  if (age < 45) return AGE_BANDS[2];
  if (age < 55) return AGE_BANDS[3];
  if (age < 65) return AGE_BANDS[4];
  return AGE_BANDS[5];
}

export const INCOME_BANDS = [
  'Under R15 000',
  'R15 000 – R30 000',
  'R30 000 – R50 000',
  'R50 000 – R80 000',
  'R80 000 – R150 000',
  'Over R150 000',
] as const;

export function incomeBand(monthly: number): string {
  if (!(monthly > 0)) return NOT_RECORDED;
  if (monthly < 15_000) return INCOME_BANDS[0];
  if (monthly < 30_000) return INCOME_BANDS[1];
  if (monthly < 50_000) return INCOME_BANDS[2];
  if (monthly < 80_000) return INCOME_BANDS[3];
  if (monthly < 150_000) return INCOME_BANDS[4];
  return INCOME_BANDS[5];
}

/** Whole years between a date of birth and `now`, or null when unusable. */
export function ageFromDateOfBirth(value: string, now: Date): number | null {
  const age = ageOnDate(value, saToday(now));
  return age !== undefined && age <= 120 ? age : null;
}

function monthlyIncome(profile: Profile): number {
  const monthly = toAmount(profile.grossMonthlyIncome);
  if (monthly > 0) return monthly;
  const annual = toAmount(profile.grossAnnualIncome);
  if (annual > 0) return annual / 12;
  return toAmount(field(profile, 'grossIncome'));
}

// ============================================================================
// FACTS
// ============================================================================

export interface BookPerson {
  id: string;
  applicationStatus?: string;
  application?: Record<string, unknown> | null;
  accountStatus?: string;
  suspended?: boolean;
  deleted?: boolean;
  profile?: Profile | null;
}

/** One person reduced to what the book figures need. Carries no name. */
export interface BookFact {
  clientId: string;
  /** Whole years, or null when no usable date of birth is recorded. */
  age: number | null;
  /** Gross monthly income in rand; 0 when none is recorded. */
  monthlyIncome: number;
  dimensions: Record<BookDimension, string>;
  measures: Record<BookMeasure, number>;
  policyCount: number;
  /** Additional evidence for opportunities, separate from the book's totals. */
  personalCover?: Pick<BookFact['measures'], 'lifeCover' | 'disabilityCover' | 'incomeProtection'>;
  hasRetirementFund?: boolean;
  applicationStarted?: boolean;
}

/** False for accounts that are no longer on the book at all. */
export function isOnTheBook(person: BookPerson): boolean {
  if (person.deleted || person.suspended) return false;
  const status = text(person.accountStatus || person.profile?.accountStatus).toLowerCase();
  return status !== 'closed' && status !== 'suspended';
}

function relationshipOf(person: BookPerson): string {
  const application = text(person.applicationStatus).toLowerCase();
  const account = text(person.accountStatus || person.profile?.accountStatus).toLowerCase();
  return application === 'approved' || account === 'approved' || account === 'active'
    ? 'Client'
    : 'Applicant';
}

// An account alone (including an invitation) does not establish that the application started.
const OPEN_APPLICATIONS = new Set([
  'in_progress',
  'incomplete',
  'pending',
  'submitted',
  'application_in_progress',
  'submitted_for_review',
  'under_review',
]);
function hasStartedApplication(person: BookPerson): boolean {
  const status = text(person.applicationStatus || person.profile?.applicationStatus).toLowerCase();
  // Signup itself writes a draft with prefilled contact details and currentStep 1.
  // Only an actual step or an independent progress signal establishes activity.
  if (status === 'draft') {
    const app = person.application;
    const steps = app?.stepsCompleted ?? app?.steps_completed;
    if (
      (Array.isArray(steps) && steps.length > 0) ||
      Number(app?.currentStep ?? app?.current_step) > 1
    )
      return true;
  } else if (OPEN_APPLICATIONS.has(status)) return true;
  else if (status && status !== 'none' && status !== 'unknown') return false;
  const account = text(person.accountStatus || person.profile?.accountStatus).toLowerCase();
  return account === 'application_in_progress' || account === 'submitted_for_review';
}

export interface BuildFactOptions {
  now: Date;
  /** Adviser display names by user id. An unknown id reads "Unassigned". */
  adviserNames?: ReadonlyMap<string, string>;
}

export function buildBookFact(
  person: BookPerson,
  policies: readonly KvPolicy[],
  fieldsByCategory: ReadonlyMap<string, readonly SchemaField[]>,
  options: BuildFactOptions,
): BookFact {
  const profile: Profile = person.profile ?? {};
  const adviserId = field(profile, 'adviserId');
  const live = policies.filter((policy) => policy && !policy.archived);
  const age = ageFromDateOfBirth(field(profile, 'dateOfBirth'), options.now);
  const income = monthlyIncome(profile);

  return {
    clientId: person.id,
    age,
    monthlyIncome: income,
    dimensions: {
      ageBand: ageBand(age),
      gender: normaliseGender(field(profile, 'gender')),
      maritalStatus: normaliseMaritalStatus(field(profile, 'maritalStatus')),
      province: normaliseProvince(text(profile.residentialProvince)),
      employmentStatus: normaliseEmployment(text(profile.employmentStatus)),
      incomeBand: incomeBand(income),
      relationship: relationshipOf(person),
      adviser: adviserId ? (options.adviserNames?.get(adviserId) ?? 'Unassigned') : 'Unassigned',
    },
    ...summarisePolicies(live, fieldsByCategory),
    applicationStarted: hasStartedApplication(person),
    policyCount: live.length,
  };
}

// ============================================================================
// AGGREGATION
// ============================================================================

export interface BookGroup {
  /** The dimension value, e.g. "35–44". "All" for the overall row. */
  label: string;
  people: number;
  /** People in the group with at least one live policy. */
  withPolicies: number;
  policies: number;
  measures: Record<BookMeasure, number>;
}

export type BookFilters = Partial<Record<BookDimension, string>>;

function emptyGroup(label: string): BookGroup {
  return { label, people: 0, withPolicies: 0, policies: 0, measures: emptyMeasures() };
}

function addTo(group: BookGroup, fact: BookFact): void {
  group.people += 1;
  group.policies += fact.policyCount;
  if (fact.policyCount > 0) group.withPolicies += 1;
  for (const measure of BOOK_MEASURES) group.measures[measure] += fact.measures[measure];
}

function round(group: BookGroup): BookGroup {
  for (const measure of BOOK_MEASURES) {
    group.measures[measure] = Math.round(group.measures[measure] * 100) / 100;
  }
  return group;
}

export function inScope(fact: BookFact, scope: BookScope): boolean {
  if (scope === 'all') return true;
  return fact.dimensions.relationship === (scope === 'clients' ? 'Client' : 'Applicant');
}

/** Case-insensitive, so "female" matches the stored "Female". */
export function matchesFilters(fact: BookFact, filters: BookFilters): boolean {
  return Object.entries(filters).every(([dimension, wanted]) => {
    if (!wanted) return true;
    const actual = fact.dimensions[dimension as BookDimension];
    return actual !== undefined && actual.toLowerCase() === wanted.toLowerCase();
  });
}

/** Fixed display order for banded dimensions; others sort by head count. */
const ORDERED: Partial<Record<BookDimension, readonly string[]>> = {
  ageBand: AGE_BANDS,
  incomeBand: INCOME_BANDS,
  relationship: ['Client', 'Applicant'],
};

function sortGroups(dimension: BookDimension, groups: BookGroup[]): BookGroup[] {
  const order = ORDERED[dimension];
  const rank = (label: string) => {
    if (label === NOT_RECORDED) return Number.MAX_SAFE_INTEGER;
    const index = order?.indexOf(label) ?? -1;
    return index === -1 ? Number.MAX_SAFE_INTEGER - 1 : index;
  };
  return groups.sort((a, b) => {
    const byRank = rank(a.label) - rank(b.label);
    if (byRank !== 0) return byRank;
    return b.people - a.people || a.label.localeCompare(b.label);
  });
}

export function totalsOf(facts: readonly BookFact[]): BookGroup {
  const total = emptyGroup('All');
  for (const fact of facts) addTo(total, fact);
  return round(total);
}

export function groupBy(facts: readonly BookFact[], dimension: BookDimension): BookGroup[] {
  const groups = new Map<string, BookGroup>();
  for (const fact of facts) {
    const label = fact.dimensions[dimension];
    let group = groups.get(label);
    if (!group) {
      group = emptyGroup(label);
      groups.set(label, group);
    }
    addTo(group, fact);
  }
  return sortGroups(dimension, [...groups.values()].map(round));
}

/** How many people have each dimension recorded: what a breakdown rests on. */
export function completeness(facts: readonly BookFact[]): Record<BookDimension, number> {
  const counts = Object.fromEntries(BOOK_DIMENSIONS.map((d) => [d, 0])) as Record<
    BookDimension,
    number
  >;
  for (const fact of facts) {
    for (const dimension of BOOK_DIMENSIONS) {
      const value = fact.dimensions[dimension];
      if (value !== NOT_RECORDED && value !== 'Unassigned') counts[dimension] += 1;
    }
  }
  return counts;
}
