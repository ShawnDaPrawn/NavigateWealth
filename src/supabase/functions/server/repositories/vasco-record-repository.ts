/**
 * Vasco record repository
 * =======================
 *
 * The KV namespaces Vasco reads when it looks something up for a person, and
 * the one it writes (the daily book snapshot). Every namespace here already
 * existed; they are named once so the Vasco tools and the book-insights
 * service read through the repository layer instead of adding to the direct
 * `kv_store` call sites the `kv-direct-access` ratchet counts.
 *
 * A client's rows are spread over namespaces that put the client id first in
 * the row id (`risk-planning-fna:client:<clientId>:<fnaId>`), so the per-client
 * reads below are `listWithKeys(reason, '<clientId>:')` — a bounded prefix
 * read, not a scan of the namespace.
 */

import { createKvRepository, type KvRepository } from './kv-repository.ts';
import type { KvSchema } from '../integrations-types.ts';

type Row = Record<string, unknown>;

/** Product schemas (`config:schema:<categoryId>`): the names behind policy field ids. */
export const productSchemas = createKvRepository<KvSchema>('config:schema:');

/** `user_profile:<clientId>:client_keys` — the totals shown on a client's profile. */
export const profileFacets = createKvRepository<Row>('user_profile:');
export const clientKeysId = (clientId: string) => `${clientId}:client_keys`;

/** `security:<userId>` — suspended / deleted flags. */
export const accountSecurity = createKvRepository<{ suspended?: boolean; deleted?: boolean }>(
  'security:',
);

/** Needs analyses, one namespace per planning area, ids `<clientId>:<analysisId>`. */
export const NEEDS_ANALYSIS_AREAS = {
  risk: 'risk-planning-fna:client:',
  medical: 'medical-fna:client:',
  retirement: 'retirement-fna:client:',
  investment: 'investment-ina:client:',
  tax: 'tax-planning-fna:client:',
  estate: 'estate-planning-fna:client:',
} as const;

export type NeedsAnalysisArea = keyof typeof NEEDS_ANALYSIS_AREAS;

const needsAnalysisRepos = Object.fromEntries(
  Object.entries(NEEDS_ANALYSIS_AREAS).map(([area, namespace]) => [
    area,
    createKvRepository<Row>(namespace),
  ]),
) as Record<NeedsAnalysisArea, KvRepository<Row>>;

const communicationLog = createKvRepository<Row>('communication_log:');
const clientDocuments = createKvRepository<Row>('doc:');
const clientDocumentsLegacy = createKvRepository<Row>('document:');
// The tax and estate planning modules keep their uploads in their own namespaces.
const taxPlanningDocuments = createKvRepository<Row>('tax_doc:');
const estatePlanningDocuments = createKvRepository<Row>('estate_doc:');
const esignByClient = createKvRepository<Row>('esign:client:');
const clientFacets = createKvRepository<Row>('client:');

async function rowsFor(repo: KvRepository<Row>, idPrefix: string, reason: string): Promise<Row[]> {
  const rows = await repo.listWithKeys(reason, idPrefix);
  return rows.map((row) => row.value).filter((value) => value && typeof value === 'object');
}

/** Every saved needs analysis for one client in one planning area. */
export function listNeedsAnalyses(clientId: string, area: NeedsAnalysisArea): Promise<Row[]> {
  return rowsFor(needsAnalysisRepos[area], `${clientId}:`, `Vasco reads ${area} analyses`);
}

/** Messages sent to one client. */
export function listCommunications(clientId: string): Promise<Row[]> {
  return rowsFor(communicationLog, `${clientId}:`, 'Vasco reads communication history');
}

/** Documents on one client's file, including tax and estate planning uploads. */
export async function listDocuments(clientId: string): Promise<Row[]> {
  const groups = await Promise.all(
    [clientDocuments, clientDocumentsLegacy, taxPlanningDocuments, estatePlanningDocuments].map(
      (repo) => rowsFor(repo, `${clientId}:`, 'Vasco reads document history'),
    ),
  );
  return groups.flat();
}

/** Documents sent to one client for signature. */
export function listSignatureRequests(clientId: string): Promise<Row[]> {
  return rowsFor(esignByClient, `${clientId}:`, 'Vasco reads signature requests');
}

/** One client's nominated beneficiaries. */
export function listBeneficiaries(clientId: string): Promise<Row[]> {
  return rowsFor(clientFacets, `${clientId}:beneficiary:`, 'Vasco reads beneficiaries');
}

/** One client's risk profile, or null when none has been captured. */
export function getRiskProfile(clientId: string): Promise<Row | null> {
  return clientFacets.get(`${clientId}:risk_profile`);
}

// ---------------------------------------------------------------------------
// Book snapshots
// ---------------------------------------------------------------------------

/** Headline book figures on one day. Totals only: no client is identifiable. */
export interface BookDailySnapshot {
  /** `YYYY-MM-DD`, South African date. */
  date: string;
  recordedAt: string;
  people: number;
  clients: number;
  applicants: number;
  measures: Record<string, number>;
}

/** `book-insights:daily:<YYYY-MM-DD>` — one row a day, so the figures have a history. */
export const bookDailySnapshots = createKvRepository<BookDailySnapshot>('book-insights:daily:');
