/**
 * Inbound filters, server side: the rules live in `quality_issue_filters`
 * (migration `20261206200112`), which only this function reads and
 * writes. The matching itself is shared with the screen
 * (`shared/quality/inboundFilters.ts`).
 *
 * The ingest routes ask `dropIfFiltered` for every browser report, so the
 * rules are kept in memory for a minute. A rule added or removed through this
 * module takes effect at once in the instance that handled it and within a
 * minute in the others.
 */
import { createModuleLogger } from './stderr-logger.ts';
import { getClient } from './quality-issue-events.ts';
import {
  MAX_INBOUND_FILTERS,
  asInboundFilters,
  matchInboundFilter,
  type InboundFilter,
  type InboundFilterInput,
} from '../../../shared/quality/inboundFilters.ts';

const log = createModuleLogger('quality-issue-filters');

const TABLE = 'quality_issue_filters';
const COLUMNS = 'id, field, value, note, created_at, dropped, last_dropped_at';
const CACHE_MS = 60 * 1000;

let cache: { at: number; filters: InboundFilter[] } | null = null;

/** For tests: forget the rules held in memory. */
export function resetInboundFilterCache(): void {
  cache = null;
}

function toFilters(rows: unknown): InboundFilter[] {
  return asInboundFilters(
    (Array.isArray(rows) ? rows : []).map((row) => ({
      id: row?.id,
      field: row?.field,
      value: row?.value,
      note: row?.note ?? undefined,
      createdAt: row?.created_at,
      dropped: row?.dropped,
      lastDroppedAt: row?.last_dropped_at ?? undefined,
    })),
  );
}

/**
 * How many rules a read takes. Well above the cap on adding
 * (MAX_INBOUND_FILTERS), on purpose: the cap is checked before a rule is
 * added, not with it, so two admins adding at once can leave one more than
 * the cap. Every rule that exists is read, applied and shown; the cap only
 * decides whether another can be added. Capping the read as well would let
 * the oldest rule stop filtering without anyone removing it.
 */
const READ_LIMIT = 200;

/** Every rule, newest first. Throws when the table cannot be read. */
export async function listInboundFilters(): Promise<InboundFilter[]> {
  const client = getClient();
  if (!client) return [];
  const { data, error } = await client
    .from(TABLE)
    .select(COLUMNS)
    .order('created_at', { ascending: false })
    .limit(READ_LIMIT);
  if (error) throw new Error(`Reading inbound filters failed: ${error.message}`);
  const filters = toFilters(data);
  cache = { at: Date.now(), filters };
  return filters;
}

export type AddInboundFilterResult =
  { ok: true; filter: InboundFilter } | { ok: false; reason: 'full' | 'duplicate' };

/** Add a rule. `createdBy` is the admin's user id; it stays in the table. */
export async function addInboundFilter(
  input: InboundFilterInput,
  createdBy?: string,
): Promise<AddInboundFilterResult> {
  const client = getClient();
  if (!client) throw new Error('The filters table is not reachable from this environment.');

  const existing = await listInboundFilters();
  if (existing.length >= MAX_INBOUND_FILTERS) return { ok: false, reason: 'full' };

  const { data, error } = await client
    .from(TABLE)
    .insert({
      field: input.field,
      value: input.value,
      note: input.note ?? null,
      created_by: createdBy ?? null,
    })
    .select(COLUMNS);
  if (error) {
    // 23505: the same field and text is already a rule.
    if (error.code === '23505') return { ok: false, reason: 'duplicate' };
    throw new Error(`Adding an inbound filter failed: ${error.message}`);
  }
  const [filter] = toFilters(data);
  if (!filter) throw new Error('Adding an inbound filter returned no row.');
  cache = null;
  return { ok: true, filter };
}

export async function removeInboundFilter(id: string): Promise<void> {
  const client = getClient();
  if (!client) throw new Error('The filters table is not reachable from this environment.');
  const { error } = await client.from(TABLE).delete().eq('id', id);
  if (error) throw new Error(`Removing an inbound filter failed: ${error.message}`);
  cache = null;
}

/**
 * The rules to apply to a report. When the table cannot be read, the rules
 * last read stand for another minute (none, on a cold start): a table that is
 * down must not be asked again for every report that arrives.
 */
async function activeFilters(): Promise<InboundFilter[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.filters;
  const lastRead = cache?.filters ?? [];
  try {
    return await listInboundFilters();
  } catch (error) {
    log.warn('Inbound filters could not be read; using the rules last read', {
      error: error instanceof Error ? error.message : String(error),
      rules: lastRead.length,
    });
    cache = { at: Date.now(), filters: lastRead };
    return lastRead;
  }
}

/**
 * True when a browser report matches a rule and must not be stored. The drop
 * is counted on the rule. Never throws: with no rules to hand the report is
 * kept, because a filter that fails must fail open.
 */
export async function dropIfFiltered(report: {
  message?: unknown;
  href?: unknown;
  userAgent?: unknown;
}): Promise<boolean> {
  try {
    const filter = matchInboundFilter(await activeFilters(), report);
    if (!filter) return false;
    const client = getClient();
    const counted = await client?.rpc('record_quality_issue_filter_drop', { p_id: filter.id });
    if (counted?.error) {
      log.warn('Counting a filtered report failed', { error: counted.error.message });
    }
    return true;
  } catch (error) {
    log.warn('Inbound filters could not be applied; keeping the report', {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}
