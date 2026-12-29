/**
 * A client's record, as Vasco reads it.
 *
 * The portal assistant used to paste a client's entire record — profile,
 * every policy, every needs analysis, every message and document — into the
 * prompt of every message, as raw stored JSON. Three things were wrong with
 * that. It was large, so answers were slow and each one paid for data the
 * question never touched. Policy figures were keyed by schema field id
 * (`rp_2: 1500000`), which the model had to guess the meaning of. And it sent
 * identity numbers and bank details to the model, which no financial question
 * needs.
 *
 * Here the record is split into sections Vasco asks for by name, policies are
 * read through their product schema so every figure carries its label, and
 * identifiers are left out.
 */

import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import type { KvPolicy } from './integrations-types.ts';
import {
  clientPolicies,
  clientProfiles,
  profileId,
} from './repositories/integration-book-repository.ts';
import {
  clientKeysId,
  getRiskProfile,
  listBeneficiaries,
  listCommunications,
  listDocuments,
  listSignatureRequests,
  profileFacets,
} from './repositories/vasco-record-repository.ts';
import {
  NEEDS_ANALYSIS_AREAS,
  readNeedsAnalyses,
} from './repositories/needs-analysis-repository.ts';
import { loadSchemaFields } from './book-insights-service.ts';
import { ageFromDateOfBirth, measuresFromPolicies, toAmount } from './book-insights-core.ts';
import { getPortfolioSummary } from './client-portal-service.ts';
import { withoutLeftOut } from './needs-analysis-client-view.ts';
import {
  CLIENT_POLICY_FIELD_TYPES,
  CLIENT_VIEW,
  pickAllowed,
  type Allowed,
} from './vasco-client-view.ts';
import { smokingAnswer } from '../../../shared/client-profile/unanswered.ts';

const log = createModuleLogger('vasco-client-record');

/** Whose conversation the record is read into: `vasco-client-view.ts` says why. */
export type RecordView = 'client' | 'staff';

export const CLIENT_RECORD_SECTIONS = [
  'profile',
  'policies',
  'portfolio',
  'needs_analyses',
  'documents',
  'communications',
  'beneficiaries',
  'risk_profile',
] as const;

export type ClientRecordSection = (typeof CLIENT_RECORD_SECTIONS)[number];

export const CLIENT_RECORD_SECTION_HELP: Record<ClientRecordSection, string> = {
  profile: 'personal details, family, employment, income, assets and liabilities',
  policies: 'every policy and product with its provider, cover amounts, values and premiums',
  portfolio: 'the dashboard summary: wealth, cover and planning status per area',
  needs_analyses: 'the latest financial needs analysis per planning area, with its results',
  documents: 'documents on file and documents sent for signature',
  communications: 'recent messages sent to the client',
  beneficiaries: 'nominated beneficiaries',
  risk_profile: 'the investment risk profile',
};

type Row = Record<string, unknown>;

// ============================================================================
// COMPACTING
// ============================================================================

/**
 * Left out of everything Vasco reads. Identity and banking identifiers, and
 * platform bookkeeping that says nothing about a person's finances.
 */
const WITHHELD =
  /^(idNumber|passportNumber|idPassportNumber|spouseId|taxNumber|workPermitNumber|identityDocuments|bankAccounts|accountNumber|password|token|signature|signatureData|_applicationMeta|_answersChangedAt|metadata|extraction|extractionHistory|lastFieldMappingsSnapshot|integrationSyncHistory|document|lockedFields)$/i;

const MAX_STRING = 600;
const MAX_DEPTH = 6;

/** Drop empty values, withheld keys and oversized strings; keep the shape. */
export function compact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    return trimmed.length > MAX_STRING ? `${trimmed.slice(0, MAX_STRING)}…` : trimmed;
  }
  if (typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return undefined;

  if (Array.isArray(value)) {
    const items = value
      .map((item) => compact(item, depth + 1))
      .filter((item) => item !== undefined);
    return items.length > 0 ? items : undefined;
  }

  const out: Row = {};
  for (const [key, child] of Object.entries(value as Row)) {
    if (WITHHELD.test(key)) continue;
    const kept = compact(child, depth + 1);
    if (kept !== undefined) out[key] = kept;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** A stored value as this reader may see it. */
function read(value: unknown, allowed: Allowed, view: RecordView): unknown {
  return compact(view === 'staff' ? value : pickAllowed(value, allowed));
}

function readRows(rows: Row[], allowed: Allowed, view: RecordView): unknown[] {
  return rows.map((row) => read(row, allowed, view)).filter((row) => row !== undefined);
}

/** Each section's serialised ceiling, so one lookup cannot crowd out the rest. */
const SECTION_MAX_CHARS = 14_000;

/** Trim a list from its tail until it serialises within the ceiling. */
function fitList(
  items: unknown[],
  maxChars = SECTION_MAX_CHARS,
): { items: unknown[]; omitted: number } {
  const kept = [...items];
  while (kept.length > 1 && JSON.stringify(kept).length > maxChars) kept.pop();
  return { items: kept, omitted: items.length - kept.length };
}

function timestampOf(row: unknown): number {
  if (!row || typeof row !== 'object') return 0;
  const record = row as Row;
  for (const key of [
    'updatedAt',
    'updated_at',
    'createdAt',
    'created_at',
    'sentAt',
    'sent_at',
    'uploadDate',
    'uploadedAt',
    'date',
    'timestamp',
  ]) {
    const value = record[key];
    if (typeof value === 'string') {
      const time = new Date(value).getTime();
      if (Number.isFinite(time)) return time;
    }
  }
  return 0;
}

export function newestFirst<T>(rows: T[]): T[] {
  return [...rows].sort((a, b) => timestampOf(b) - timestampOf(a));
}

// ============================================================================
// SECTIONS
// ============================================================================

const CATEGORY_LABELS: Record<string, string> = {
  risk_planning: 'Risk cover',
  medical_aid: 'Medical aid',
  retirement_planning: 'Retirement',
  retirement_pre: 'Retirement savings',
  retirement_post: 'Retirement income (living annuity)',
  retirement_post_fixed: 'Retirement income (guaranteed annuity)',
  investments: 'Investment',
  investments_voluntary: 'Investment (voluntary)',
  investments_guaranteed: 'Investment (guaranteed)',
  employee_benefits: 'Employee benefits',
  employee_benefits_risk: 'Employee benefits (risk)',
  employee_benefits_retirement: 'Employee benefits (retirement)',
  estate_planning: 'Estate planning',
  tax_planning: 'Tax planning',
};

function categoryLabel(categoryId: string): string {
  return CATEGORY_LABELS[categoryId] ?? categoryId.replace(/_/g, ' ');
}

async function loadPolicies(clientId: string): Promise<KvPolicy[]> {
  const stored = await clientPolicies.get(clientId);
  return Array.isArray(stored)
    ? stored.filter((policy) => policy && typeof policy === 'object')
    : [];
}

/** Policies with their totals, and each figure under its field's name rather than its field's id. */
export async function policiesInWords(
  live: KvPolicy[],
  view: RecordView = 'staff',
  maxChars = SECTION_MAX_CHARS,
) {
  const fieldsByCategory = await loadSchemaFields(live.map((policy) => policy.categoryId));

  const policies = live.map((policy) => {
    const fields = fieldsByCategory.get(policy.categoryId) ?? [];
    const byId = new Map(fields.map((field) => [field.id, field]));
    const details: Row = {};
    for (const [fieldId, value] of Object.entries(policy.data ?? {})) {
      const field = byId.get(fieldId);
      if (view === 'client' && !CLIENT_POLICY_FIELD_TYPES.has(field?.type)) continue;
      const kept = compact(value);
      if (kept === undefined) continue;
      details[field?.name ?? fieldId] = kept;
    }
    return {
      type: categoryLabel(policy.categoryId),
      provider: policy.providerName || undefined,
      lastUpdated: policy.updatedAt || undefined,
      details,
    };
  });

  const fitted = fitList(policies, maxChars);
  return {
    totals: measuresFromPolicies(live, fieldsByCategory),
    policies: fitted.items,
    ...(fitted.omitted > 0 ? { omitted: fitted.omitted } : {}),
    note: 'Amounts are in rand. Totals: assetsUnderManagement = retirementAssets + investmentAssets; incomeProtection is a monthly benefit.',
  };
}

async function policiesSection(clientId: string, view: RecordView): Promise<unknown> {
  const all = await loadPolicies(clientId);
  const live = all.filter((policy) => !policy.archived);
  if (live.length === 0) {
    return {
      policies: [],
      note: 'No policies have been captured on the platform for this client.',
    };
  }
  return {
    ...(await policiesInWords(live, view)),
    ...(all.length > live.length ? { archivedPolicies: all.length - live.length } : {}),
  };
}

async function profileSection(clientId: string, view: RecordView): Promise<unknown> {
  const [profile, totals] = await Promise.all([
    clientProfiles.get(profileId(clientId)),
    profileFacets.get(clientKeysId(clientId)),
  ]);
  // Without an answer about smoking a stored "no" may be nobody's.
  const said =
    profile && !smokingAnswer(profile) ? { ...profile, smokerStatus: undefined } : profile;
  return {
    profile: read(said, CLIENT_VIEW.profile, view) ?? {},
    ...(totals && view === 'staff' ? { productTotals: compact(totals) } : {}),
    note: 'Identity numbers, tax numbers and bank account details are deliberately withheld from Vasco.',
  };
}

async function needsAnalysesSection(clientId: string, view: RecordView): Promise<unknown> {
  // Published analyses only: a draft is the adviser's working copy, and Vasco
  // answers clients too. A draft is mentioned, never quoted.
  const byArea = await readNeedsAnalyses(clientId);
  const present = NEEDS_ANALYSIS_AREAS.map((area) => byArea[area])
    .filter((entry) => entry.saved > 0 || entry.published)
    .map(({ area, saved, published }) => {
      if (!published) {
        return {
          area,
          saved,
          published: false,
          note: 'A draft is in progress; nothing is published yet.',
        };
      }
      const told = view === 'staff' ? published : withoutLeftOut(published);
      const latest = read(told, CLIENT_VIEW.analysis[area], view);
      const serialised = JSON.stringify(latest ?? {});
      return {
        area,
        saved,
        published: true,
        latest:
          serialised.length > SECTION_MAX_CHARS / 2
            ? `${serialised.slice(0, SECTION_MAX_CHARS / 2)}… [cut]`
            : latest,
      };
    });
  return present.length > 0
    ? { analyses: present }
    : { analyses: [], note: 'No needs analysis has been completed for this client yet.' };
}

async function documentsSection(clientId: string, view: RecordView): Promise<unknown> {
  const [documents, signatures] = await Promise.all([
    listDocuments(clientId),
    listSignatureRequests(clientId),
  ]);
  // The portal's own list leaves hidden files out (a message's attachment).
  const listed = view === 'staff' ? documents : documents.filter((row) => !row.isHidden);
  const onFile = fitList(
    readRows(newestFirst(listed).slice(0, 40), CLIENT_VIEW.document, view),
    SECTION_MAX_CHARS / 2,
  );
  const forSignature = fitList(
    readRows(newestFirst(signatures).slice(0, 25), CLIENT_VIEW.signature, view),
    SECTION_MAX_CHARS / 2,
  );
  return { onFile: onFile.items, forSignature: forSignature.items };
}

async function communicationsSection(clientId: string, view: RecordView): Promise<unknown> {
  const rows = newestFirst(await listCommunications(clientId)).slice(0, 20);
  return { recent: fitList(readRows(rows, CLIENT_VIEW.message, view)).items };
}

async function beneficiariesSection(clientId: string, view: RecordView): Promise<unknown> {
  const rows = await listBeneficiaries(clientId);
  return { beneficiaries: fitList(readRows(rows, CLIENT_VIEW.beneficiary, view)).items };
}

type SectionLoader = (clientId: string, view: RecordView) => Promise<unknown>;

const SECTION_LOADERS: Record<ClientRecordSection, SectionLoader> = {
  profile: profileSection,
  policies: policiesSection,
  portfolio: async (clientId) => compact(await getPortfolioSummary(clientId)) ?? {},
  needs_analyses: needsAnalysesSection,
  documents: documentsSection,
  communications: communicationsSection,
  beneficiaries: beneficiariesSection,
  risk_profile: async (clientId, view) =>
    read(await getRiskProfile(clientId), CLIENT_VIEW.riskProfile, view) ?? {
      note: 'No risk profile has been captured.',
    },
};

export function isClientRecordSection(value: unknown): value is ClientRecordSection {
  return typeof value === 'string' && (CLIENT_RECORD_SECTIONS as readonly string[]).includes(value);
}

/**
 * The requested sections of one client's record, as the client may see them
 * unless the caller asks for the staff view. A section that fails to load says
 * so in place of its data, so one bad read does not lose the others.
 */
export async function loadClientRecord(
  clientId: string,
  sections: readonly ClientRecordSection[],
  view: RecordView = 'client',
): Promise<Record<string, unknown>> {
  const wanted = [...new Set(sections)];
  const loaded = await Promise.all(
    wanted.map(async (section) => {
      try {
        return [section, await SECTION_LOADERS[section](clientId, view)] as const;
      } catch (error) {
        log.warn('Client record section failed to load', { section, error: getErrMsg(error) });
        return [section, { error: 'This section could not be loaded just now.' }] as const;
      }
    }),
  );
  return Object.fromEntries(loaded);
}

// ============================================================================
// SNAPSHOT — the few lines every turn starts with
// ============================================================================

export interface ClientSnapshot {
  exists: boolean;
  firstName: string;
  fullName: string;
  /** Plain-text facts for the prompt. Empty when the client has no profile. */
  summary: string;
}

/** One text field of a profile, which older records keep under `personalInformation`. */
export function profileText(profile: Row, name: string): string {
  const flat = profile[name];
  if (typeof flat === 'string' && flat.trim()) return flat.trim();
  const nested = profile.personalInformation;
  if (nested && typeof nested === 'object') {
    const value = (nested as Row)[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function rand(amount: number): string {
  // Grouped by hand: `toLocaleString` separates with a non-breaking space on
  // some runtimes and a comma on others.
  return `R${String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`;
}

/**
 * Who the client is, in a dozen lines. Enough for Vasco to greet them, pitch
 * an answer to their stage of life and know what is worth looking up; the
 * detail stays behind the record tool.
 */
export async function loadClientSnapshot(
  clientId: string,
  now = new Date(),
): Promise<ClientSnapshot> {
  const [profileRow, policies] = await Promise.all([
    clientProfiles.get(profileId(clientId)).catch(() => null),
    loadPolicies(clientId).catch(() => [] as KvPolicy[]),
  ]);
  if (!profileRow) return { exists: false, firstName: '', fullName: '', summary: '' };

  const profile = profileRow as Row;
  const firstName = profileText(profile, 'firstName');
  const lastName = profileText(profile, 'lastName') || profileText(profile, 'surname');
  const fullName = `${firstName} ${lastName}`.trim();

  const lines: string[] = [];
  if (fullName) lines.push(`Name: ${fullName}`);
  const age = ageFromDateOfBirth(profileText(profile, 'dateOfBirth'), now);
  if (age !== null) lines.push(`Age: ${age}`);
  const marital = profileText(profile, 'maritalStatus');
  if (marital) lines.push(`Marital status: ${marital}`);
  if (Array.isArray(profile.familyMembers) && profile.familyMembers.length > 0) {
    lines.push(`Family members on record: ${profile.familyMembers.length}`);
  }
  const employment = profileText(profile, 'employmentStatus');
  if (employment) lines.push(`Employment: ${employment}`);
  const income = toAmount(profile.grossMonthlyIncome) || toAmount(profile.grossAnnualIncome) / 12;
  if (income > 0) lines.push(`Gross monthly income: ${rand(income)}`);

  const live = policies.filter((policy) => !policy.archived);
  if (live.length === 0) {
    lines.push('Policies captured on the platform: none yet');
  } else {
    const byType = new Map<string, number>();
    for (const policy of live) {
      const label = categoryLabel(policy.categoryId);
      byType.set(label, (byType.get(label) ?? 0) + 1);
    }
    lines.push(
      `Policies captured on the platform: ${[...byType].map(([label, count]) => `${count} × ${label}`).join(', ')}`,
    );
    try {
      const measures = measuresFromPolicies(
        live,
        await loadSchemaFields(live.map((policy) => policy.categoryId)),
      );
      if (measures.lifeCover > 0) lines.push(`Life cover: ${rand(measures.lifeCover)}`);
      if (measures.disabilityCover > 0)
        lines.push(`Disability cover: ${rand(measures.disabilityCover)}`);
      if (measures.severeIllnessCover > 0)
        lines.push(`Severe illness cover: ${rand(measures.severeIllnessCover)}`);
      if (measures.incomeProtection > 0)
        lines.push(`Income protection: ${rand(measures.incomeProtection)} a month`);
      if (measures.retirementAssets > 0)
        lines.push(`Retirement assets: ${rand(measures.retirementAssets)}`);
      if (measures.investmentAssets > 0)
        lines.push(`Investment assets: ${rand(measures.investmentAssets)}`);
    } catch (error) {
      log.warn('Client snapshot totals unavailable', { error: getErrMsg(error) });
    }
  }

  return { exists: true, firstName, fullName, summary: lines.join('\n') };
}
