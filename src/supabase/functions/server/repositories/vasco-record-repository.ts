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
 * the row id (`communication_log:<clientId>:<id>`), so the per-client
 * reads below are `listWithKeys(reason, '<clientId>:')` — a bounded prefix
 * read, not a scan of the namespace.
 *
 * Needs analyses are read through `needs-analysis-repository.ts`, which knows
 * where each planning area keeps them.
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

const communicationLog = createKvRepository<Row>('communication_log:');
const clientDocuments = createKvRepository<Row>('doc:');
const clientDocumentsLegacy = createKvRepository<Row>('document:');
// The tax and estate planning modules keep their uploads in their own namespaces.
const taxPlanningDocuments = createKvRepository<Row>('tax_doc:');
const estatePlanningDocuments = createKvRepository<Row>('estate_doc:');
const esignByClient = createKvRepository<string[]>('esign:client:');
const esignEnvelopes = createKvRepository<Row>('esign:envelope:');
const clientFacets = createKvRepository<Row>('client:');

async function rowsFor(repo: KvRepository<Row>, idPrefix: string, reason: string): Promise<Row[]> {
  const rows = await repo.listWithKeys(reason, idPrefix);
  return rows.map((row) => row.value).filter((value) => value && typeof value === 'object');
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

/** Documents sent to one client for signature. Their row lists envelope ids. */
export async function listSignatureRequests(clientId: string): Promise<Row[]> {
  const ids = await esignByClient.get(`${clientId}:envelopes`);
  const rows = Array.isArray(ids) ? await esignEnvelopes.getMany(ids) : [];
  return rows.filter((row): row is Row => !!row && !row.deleted_at && row.status !== 'draft');
}

/** One client's nominated beneficiaries. */
export function listBeneficiaries(clientId: string): Promise<Row[]> {
  return rowsFor(clientFacets, `${clientId}:beneficiary:`, 'Vasco reads beneficiaries');
}

/** One client's risk profile: the questionnaire on their profile, or null until it is done. */
export async function getRiskProfile(clientId: string): Promise<Row | null> {
  const profile = await profileFacets.get(`${clientId}:personal_info`);
  const assessment = profile?.riskAssessment as Row | undefined;
  return assessment?.riskCategory ? assessment : null;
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
