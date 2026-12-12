/**
 * Audit trail storage — `public.admin_audit_log`.
 * ===============================================
 *
 * Owns the table (migration `20261211232850_admin_audit_log`) and nothing
 * else: one insert, and the three reads the audit trail screen makes.
 *
 * READS GO THROUGH DATABASE FUNCTIONS, and only through them. Each function
 * leaves out restricted entries and entries made by clients, so no route can
 * forget to. Do not add a `from('admin_audit_log').select(...)` here: that is
 * the one query that could show a restricted entry.
 *
 * THE TABLE IS APPEND-ONLY. service_role holds SELECT and INSERT, and a
 * trigger refuses UPDATE, DELETE and TRUNCATE. There is no update or delete
 * in this file and there cannot be one.
 *
 * The client is lazy: constructing it at module top level crashes the
 * function on deploy. Without SUPABASE_URL (unit tests) there is no client,
 * `insertAuditRow` is a no-op and the reads answer empty.
 */
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2.49.8';

export const ADMIN_AUDIT_TABLE = 'admin_audit_log';

/** The largest page `admin_audit_page` will return, whatever is asked for. */
export const MAX_AUDIT_PAGE_SIZE = 500;

/** A row as it is written. */
export interface AuditInsertRow {
  occurred_at: string;
  actor_id: string;
  actor_type: 'staff' | 'service' | 'system' | 'client';
  actor_role: string;
  actor_name: string | null;
  category: string;
  action: string;
  summary: string;
  severity: 'info' | 'warning' | 'critical';
  entity_type: string | null;
  entity_id: string | null;
  metadata: Record<string, unknown> | null;
  route: string | null;
  request_id: string | null;
  restricted: boolean;
}

/** A row as `admin_audit_page` returns it. */
export interface AuditPageRow extends Omit<AuditInsertRow, 'restricted'> {
  id: string;
  total_count: number | string;
}

export interface AuditActorRow {
  actor_id: string;
  actor_type: AuditInsertRow['actor_type'];
  actor_role: string;
  actor_name: string | null;
  entries: number | string;
  last_at: string;
}

export interface AuditPageFilters {
  search?: string;
  category?: string;
  severity?: string;
  actorId?: string;
  entityType?: string;
  entityId?: string;
  /** ISO timestamp, inclusive. */
  from?: string;
  /** ISO timestamp, exclusive. */
  to?: string;
  limit: number;
  offset: number;
}

let _client: SupabaseClient | null | undefined;

function db(): SupabaseClient | null {
  if (_client !== undefined) return _client;
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  _client =
    url && key
      ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
      : null;
  return _client;
}

/** Test seam: drop the cached client so a test can change the environment. */
export function __resetAdminAuditRepositoryForTests(): void {
  _client = undefined;
}

/** Write one entry. Throws when the database refuses it; the service decides what that means. */
export async function insertAuditRow(row: AuditInsertRow): Promise<void> {
  const client = db();
  if (!client) return;
  const { error } = await client.from(ADMIN_AUDIT_TABLE).insert(row);
  if (error) throw new Error(`audit insert failed: ${error.message}`);
}

/** One page, newest first, and how many entries match in all. */
export async function pageAuditRows(
  filters: AuditPageFilters,
): Promise<{ rows: AuditPageRow[]; total: number }> {
  const client = db();
  if (!client) return { rows: [], total: 0 };
  const offset = Math.max(Math.trunc(filters.offset) || 0, 0);
  const read = async (limit: number, from: number): Promise<AuditPageRow[]> => {
    const { data, error } = await client.rpc('admin_audit_page', {
      p_search: filters.search?.trim() ? filters.search.trim() : null,
      p_category: filters.category ?? null,
      p_severity: filters.severity ?? null,
      p_actor_id: filters.actorId ?? null,
      p_entity_type: filters.entityType ?? null,
      p_entity_id: filters.entityId ?? null,
      p_from: filters.from ?? null,
      p_to: filters.to ?? null,
      p_limit: limit,
      p_offset: from,
    });
    if (error) throw new Error(`audit page query failed: ${error.message}`);
    return (data ?? []) as AuditPageRow[];
  };
  const rows = await read(
    Math.min(Math.max(Math.trunc(filters.limit) || 1, 1), MAX_AUDIT_PAGE_SIZE),
    offset,
  );
  // The total rides on the rows, so a page past the end carries none. Ask the
  // first row for it, or the caller would read "nothing matches".
  const counted = rows.length === 0 && offset > 0 ? await read(1, 0) : rows;
  return { rows, total: counted.length > 0 ? Number(counted[0].total_count) : 0 };
}

/** Everyone with an entry on the audit trail, busiest first. */
export async function listAuditActors(): Promise<AuditActorRow[]> {
  const client = db();
  if (!client) return [];
  const { data, error } = await client.rpc('admin_audit_actors');
  if (error) throw new Error(`audit actors query failed: ${error.message}`);
  return (data ?? []) as AuditActorRow[];
}
