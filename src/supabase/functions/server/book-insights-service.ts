/**
 * Book insights — loading the book and answering questions about it.
 *
 * The arithmetic lives in `book-insights-core.ts`; this file fetches what it
 * needs (the people, their policies, the product schemas, the advisers) and
 * serves two callers from one calculation: Reporting › Book insights and
 * Vasco's `get_book_stats` tool.
 *
 * Reads are cached for a few minutes per function instance. The figures are
 * sums over every person and policy, so recomputing them for each chat message
 * or each tab switch would repeat the same reads for an answer that has not
 * changed.
 */

import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { DEFAULT_SCHEMAS } from './default-schemas.ts';
import type { KvPolicy, KvSchema, SchemaField } from './integrations-types.ts';
import { clientPolicies } from './repositories/integration-book-repository.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';
import { completeClientFiles } from './repositories/client-file-repository.ts';
import {
  bookDailySnapshots,
  productSchemas,
  type BookDailySnapshot,
} from './repositories/vasco-record-repository.ts';
import {
  BOOK_DIMENSIONS,
  BOOK_DIMENSION_LABELS,
  BOOK_MEASURE_LABELS,
  buildBookFact,
  completeness,
  groupBy,
  inScope,
  isOnTheBook,
  matchesFilters,
  totalsOf,
  type BookDimension,
  type BookFact,
  type BookFilters,
  type BookGroup,
  type BookPerson,
  type BookScope,
} from './book-insights-core.ts';
import {
  OPPORTUNITY_NOTE,
  findOpportunities,
  opportunitiesFor,
  type Opportunity,
  type OpportunityPerson,
} from './book-opportunities-core.ts';

const log = createModuleLogger('book-insights');

// ============================================================================
// LOADING
// ============================================================================

/** `kv.mget` puts every key in the request URL, so batches are bounded. */
const POLICY_BATCH = 150;

const CACHE_TTL_MS = 5 * 60 * 1000;

/** Who is on the book, for looking a person up by name. */
export interface BookDirectoryEntry {
  id: string;
  name: string;
  email: string;
  /** "Client" or "Applicant" — the same wording the breakdowns use. */
  relationship: string;
}

let cache: { facts: BookFact[]; directory: BookDirectoryEntry[]; loadedAt: number } | null = null;

/** Tests only. */
export function resetBookInsightsCache(): void {
  cache = null;
}

function asPolicies(raw: unknown): KvPolicy[] {
  // A client's policies are an array; older rows wrapped it in an object.
  if (Array.isArray(raw)) return raw as KvPolicy[];
  if (raw && typeof raw === 'object') {
    const wrapped =
      (raw as { policies?: unknown; value?: unknown }).policies ??
      (raw as { value?: unknown }).value;
    if (Array.isArray(wrapped)) return wrapped as KvPolicy[];
  }
  return [];
}

async function loadPolicies(clientIds: string[]): Promise<Map<string, KvPolicy[]>> {
  const byClient = new Map<string, KvPolicy[]>();
  for (let start = 0; start < clientIds.length; start += POLICY_BATCH) {
    const batch = clientIds.slice(start, start + POLICY_BATCH);
    const rows = await clientPolicies.getMany(batch);
    batch.forEach((id, index) => {
      const policies = asPolicies(rows[index]);
      if (policies.length > 0) byClient.set(id, policies);
    });
  }
  return byClient;
}

/** The fields of each product category in use: the stored schema, else the default. */
export async function loadSchemaFields(
  categoryIds: string[],
): Promise<Map<string, readonly SchemaField[]>> {
  const unique = [...new Set(categoryIds.filter(Boolean))];
  const stored = unique.length > 0 ? await productSchemas.getMany(unique) : [];
  const fields = new Map<string, readonly SchemaField[]>();
  unique.forEach((categoryId, index) => {
    const schema = (stored[index] ?? DEFAULT_SCHEMAS[categoryId]) as KvSchema | undefined;
    fields.set(categoryId, Array.isArray(schema?.fields) ? schema.fields : []);
  });
  return fields;
}

async function loadAdviserNames(): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  try {
    const staff = await personnelProfiles.listAll('book insights names advisers');
    for (const person of staff) {
      if (!person?.id) continue;
      names.set(
        person.id,
        `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim() || 'Adviser',
      );
    }
  } catch (error) {
    // A breakdown by adviser degrades to "Unassigned"; the totals are unaffected.
    log.warn('Could not load adviser names for book insights', { error: getErrMsg(error) });
  }
  return names;
}

interface LoadedPerson extends BookPerson {
  name: string;
  email: string;
}

/** Everybody on the book, with what they told us. */
async function loadPeople(): Promise<LoadedPerson[]> {
  // Imported on demand: the client-management service is one of the largest
  // modules on the server and most requests to this file are cache hits.
  const { ClientsService } = await import('./client-management-service.ts');
  const clients = await new ClientsService().getAllClients();
  const people = clients
    .map((client) => ({
      id: client.id,
      applicationStatus: client.applicationStatus,
      accountStatus: client.accountStatus,
      suspended: client.suspended,
      deleted: client.deleted,
      profile: (client.profile ?? null) as Record<string, unknown> | null,
      name: `${client.firstName ?? ''} ${client.lastName ?? ''}`.trim(),
      email: client.email ?? '',
    }))
    .filter(isOnTheBook);
  // An applicant's answers stand on the application until it is approved.
  const files = await completeClientFiles(
    new Map(people.map((person) => [person.id, person.profile ?? {}])),
  );
  return people.map((person) => ({ ...person, profile: files.get(person.id) ?? null }));
}

/**
 * Everyone on the book, reduced to dimensions and measures. `fresh` skips the
 * cache — used by the nightly snapshot, which must not record a stale day.
 */
export async function loadBookFacts(options: { fresh?: boolean } = {}): Promise<BookFact[]> {
  return (await loadBook(options)).facts;
}

/** Everyone on the book by name, for finding the person a question is about. */
export async function loadBookDirectory(): Promise<BookDirectoryEntry[]> {
  return (await loadBook()).directory;
}

async function loadBook(options: { fresh?: boolean } = {}): Promise<NonNullable<typeof cache>> {
  if (!options.fresh && cache && Date.now() - cache.loadedAt < CACHE_TTL_MS) return cache;

  const people = await loadPeople();
  const [policiesByClient, adviserNames] = await Promise.all([
    loadPolicies(people.map((person) => person.id)),
    loadAdviserNames(),
  ]);

  const categoryIds = [...policiesByClient.values()].flat().map((policy) => policy.categoryId);
  const fieldsByCategory = await loadSchemaFields(categoryIds);

  const now = new Date();
  const facts = people.map((person) =>
    buildBookFact(person, policiesByClient.get(person.id) ?? [], fieldsByCategory, {
      now,
      adviserNames,
    }),
  );

  const directory = people.map((person, index) => ({
    id: person.id,
    name: person.name,
    email: person.email,
    relationship: facts[index].dimensions.relationship,
  }));

  cache = { facts, directory, loadedAt: Date.now() };
  return cache;
}

// ============================================================================
// SNAPSHOTS — the history behind "start tracking"
// ============================================================================

/** Today's date in South Africa (UTC+2, no daylight saving). */
export function southAfricanDate(now = new Date()): string {
  return new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const SNAPSHOT_MIN_GAP_MS = 60 * 60 * 1000;

/**
 * Record the day's headline figures. Each day keeps its latest reading; a
 * reading less than an hour old is left alone so a busy page does not rewrite
 * the same row on every load.
 */
export async function recordDailySnapshot(
  facts: readonly BookFact[],
  now = new Date(),
): Promise<BookDailySnapshot> {
  const date = southAfricanDate(now);
  const existing = await bookDailySnapshots.get(date);
  if (existing && now.getTime() - new Date(existing.recordedAt).getTime() < SNAPSHOT_MIN_GAP_MS) {
    return existing;
  }
  const totals = totalsOf(facts);
  const snapshot: BookDailySnapshot = {
    date,
    recordedAt: now.toISOString(),
    people: totals.people,
    clients: facts.filter((fact) => inScope(fact, 'clients')).length,
    applicants: facts.filter((fact) => inScope(fact, 'applicants')).length,
    measures: totals.measures,
  };
  await bookDailySnapshots.put(date, snapshot);
  return snapshot;
}

/** Daily readings, oldest first, most recent `days`. */
export async function listDailySnapshots(days = 180): Promise<BookDailySnapshot[]> {
  const rows = await bookDailySnapshots.listAll('book insights history');
  return rows
    .filter((row) => row && typeof row.date === 'string')
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-days);
}

// ============================================================================
// ANSWERS
// ============================================================================

export interface BookInsightsReport {
  generatedAt: string;
  scope: BookScope;
  totals: BookGroup;
  /** Head counts across the whole book, whatever the scope. */
  counts: { people: number; clients: number; applicants: number };
  breakdowns: Record<BookDimension, BookGroup[]>;
  /** People in scope with each dimension recorded. */
  completeness: Record<BookDimension, number>;
  history: BookDailySnapshot[];
  /** The conversations worth having, across the whole book whatever the scope. */
  opportunities: NamedOpportunity[];
  labels: {
    measures: typeof BOOK_MEASURE_LABELS;
    dimensions: typeof BOOK_DIMENSION_LABELS;
  };
}

/** Everything the Reporting › Book insights page shows, in one read. */
export async function getBookInsights(scope: BookScope = 'all'): Promise<BookInsightsReport> {
  const { facts, directory } = await loadBook();
  const scoped = facts.filter((fact) => inScope(fact, scope));

  // Recording must never fail the report it rides on.
  let history: BookDailySnapshot[] = [];
  try {
    await recordDailySnapshot(facts);
    history = await listDailySnapshots();
  } catch (error) {
    log.warn('Book snapshot could not be recorded or read', { error: getErrMsg(error) });
  }

  return {
    generatedAt: new Date().toISOString(),
    scope,
    totals: totalsOf(scoped),
    counts: {
      people: facts.length,
      clients: facts.filter((fact) => inScope(fact, 'clients')).length,
      applicants: facts.filter((fact) => inScope(fact, 'applicants')).length,
    },
    breakdowns: Object.fromEntries(
      BOOK_DIMENSIONS.map((dimension) => [dimension, groupBy(scoped, dimension)]),
    ) as Record<BookDimension, BookGroup[]>,
    completeness: completeness(scoped),
    history,
    opportunities: nameOpportunities(findOpportunities(facts), directory, OPPORTUNITY_LIST_CAP),
    labels: { measures: BOOK_MEASURE_LABELS, dimensions: BOOK_DIMENSION_LABELS },
  };
}

// ============================================================================
// OPPORTUNITIES — the conversations worth having
// ============================================================================

export interface NamedOpportunityPerson extends OpportunityPerson {
  name: string;
}

export interface NamedOpportunity extends Omit<Opportunity, 'clients'> {
  /** The people it applies to, largest first, up to the limit asked for. */
  clients: NamedOpportunityPerson[];
}

export interface BookOpportunitiesAnswer {
  adviser: string | null;
  opportunities: NamedOpportunity[];
  note: string;
}

/** Enough for the whole of a practice's book; a guard, not a page size. */
const OPPORTUNITY_LIST_CAP = 500;

function nameOpportunities(
  opportunities: readonly Opportunity[],
  directory: readonly BookDirectoryEntry[],
  limit: number,
): NamedOpportunity[] {
  const names = new Map(directory.map((entry) => [entry.id, entry.name]));
  return opportunities.map((opportunity) => ({
    ...opportunity,
    clients: opportunity.clients.slice(0, limit).map((client) => ({
      ...client,
      name: names.get(client.clientId) || 'Unnamed client',
    })),
  }));
}

/** Who is worth a call, and why: every screen run across the book. */
export async function getBookOpportunities(
  options: { adviser?: string | null; limit?: number } = {},
): Promise<BookOpportunitiesAnswer> {
  const { facts, directory } = await loadBook();
  const adviser = options.adviser?.trim() || null;
  const limit = Math.min(Math.max(options.limit ?? OPPORTUNITY_LIST_CAP, 1), OPPORTUNITY_LIST_CAP);
  return {
    adviser,
    opportunities: nameOpportunities(findOpportunities(facts, { adviser }), directory, limit),
    note: OPPORTUNITY_NOTE,
  };
}

/** What one client's record gives an adviser to raise. Null when not on the book. */
export async function getClientOpportunities(
  clientId: string,
): Promise<{ clientId: string; name: string; raise: ReturnType<typeof opportunitiesFor> } | null> {
  const { facts, directory } = await loadBook();
  const fact = facts.find((entry) => entry.clientId === clientId);
  if (!fact) return null;
  return {
    clientId,
    name: directory.find((entry) => entry.id === clientId)?.name || 'Unnamed client',
    raise: opportunitiesFor(fact),
  };
}

export interface BookQuery {
  scope?: BookScope;
  filters?: BookFilters;
  groupBy?: BookDimension | null;
}

export interface BookQueryAnswer {
  scope: BookScope;
  filters: BookFilters;
  totals: BookGroup;
  groupedBy: BookDimension | null;
  groups: BookGroup[];
  /** People matching with the grouped dimension recorded, when grouped. */
  recordedFor: number | null;
  note: string;
}

/** One question about the book: totals for a slice, optionally broken down. */
export async function queryBook(query: BookQuery = {}): Promise<BookQueryAnswer> {
  const scope = query.scope ?? 'all';
  const filters = query.filters ?? {};
  const facts = (await loadBookFacts()).filter(
    (fact) => inScope(fact, scope) && matchesFilters(fact, filters),
  );
  const dimension = query.groupBy ?? null;

  return {
    scope,
    filters,
    totals: totalsOf(facts),
    groupedBy: dimension,
    groups: dimension ? groupBy(facts, dimension) : [],
    recordedFor: dimension ? completeness(facts)[dimension] : null,
    note:
      'Amounts are in rand. Assets under management = retirement assets + investment assets. ' +
      'Cover and funds held through an employer (employee benefits) are included. ' +
      'Income protection is a monthly benefit. Figures come from live, non-archived policies ' +
      'captured on the platform; a person with no policies captured contributes nothing.',
  };
}
