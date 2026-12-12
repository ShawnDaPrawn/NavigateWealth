/**
 * Admin Audit Service
 *
 * The audit trail: what staff, connected agents and scheduled jobs did in the
 * admin. Every module that changes something calls `record` after the change
 * has succeeded.
 *
 * WHERE IT LIVES: `public.admin_audit_log`, through
 * `repositories/admin-audit-repository.ts`. Until 2026-12 the entries were
 * key-value rows under `audit:admin:*`; every read loaded all of them, and the
 * nightly cleanup deleted them after a year. The table is append-only and
 * nothing deletes from it.
 *
 * WHO IS NAMED: the person the request was verified as (`request-context.ts`,
 * set by the auth guards), not what the call site passed. Call sites have
 * passed `'system'`, a hard-coded `'admin'` for a super admin, and an id read
 * from the request body; 626 of the first 1,490 entries named nobody for that
 * reason. A call that says it is a service or the system is left as it says:
 * a scheduled job has no signed-in person behind it.
 *
 * The person's name is stored on the entry as it was when the entry was
 * written. Summaries and metadata still carry no client personal information,
 * only record ids (Guidelines §12.2).
 *
 * RESTRICTED ENTRIES: `restricted: true` keeps an entry off the audit trail
 * screen and out of its export. It is still written. The database functions
 * the screen reads through leave restricted entries out, so nothing in this
 * file or its routes can show one.
 *
 * @module server/admin-audit-service
 */

import { createModuleLogger } from './stderr-logger.ts';
import { getRequestContext, type RequestContext } from './request-context.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';
import {
  insertAuditRow,
  listAuditActors,
  pageAuditRows,
  type AuditInsertRow,
  type AuditPageRow,
} from './repositories/admin-audit-repository.ts';

const log = createModuleLogger('admin-audit');

// ============================================================================
// Types
// ============================================================================

/** Action categories for filtering and display. */
export type AuditActionCategory =
  | 'client_lifecycle'
  | 'kv_cleanup'
  | 'configuration'
  | 'bulk_operation'
  | 'security'
  | 'permissions'
  | 'communication'
  | 'compliance'
  | 'system'
  /** A staff request that no handler recorded itself (`recordStaffRequest`). */
  | 'activity';

export const AUDIT_CATEGORIES: readonly AuditActionCategory[] = [
  'client_lifecycle',
  'kv_cleanup',
  'configuration',
  'bulk_operation',
  'security',
  'permissions',
  'communication',
  'compliance',
  'system',
  'activity',
];

/** Severity levels for visual treatment in the UI. */
export type AuditSeverity = 'info' | 'warning' | 'critical';

export const AUDIT_SEVERITIES: readonly AuditSeverity[] = ['info', 'warning', 'critical'];

/** What kind of actor made the entry. Clients are stored but never listed. */
export type AuditActorType = 'staff' | 'service' | 'system' | 'client';

export interface AdminAuditEntry {
  id: string;
  /** ISO 8601 timestamp */
  timestamp: string;
  actorId: string;
  actorType: AuditActorType;
  actorRole: string;
  /** The staff member's name when the entry was written, if it was known. */
  actorName?: string;
  category: AuditActionCategory;
  /** Machine-readable action type (e.g., 'client_suspended', 'kv_cleanup_live') */
  action: string;
  /** Human-readable summary (must not contain client personal information) */
  summary: string;
  severity: AuditSeverity;
  /** The entity type affected (e.g., 'client', 'configuration', 'system') */
  entityType?: string;
  /** The technical id of the entity affected */
  entityId?: string;
  /** Additional structured metadata (no client personal information) */
  metadata?: Record<string, unknown>;
  /** The request that made the entry, e.g. `POST /make-server-91ed8379/clients/…` */
  route?: string;
  requestId?: string;
}

export interface AuditLogInput {
  actorId: string;
  actorRole: string;
  category: AuditActionCategory;
  action: string;
  summary: string;
  severity?: AuditSeverity;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  /** Keep this entry off the audit trail screen and out of its export. */
  restricted?: boolean;
}

export interface AuditQueryFilters {
  /** Matches the summary, action, person, entity type and entity id. */
  search?: string;
  category?: AuditActionCategory;
  actorId?: string;
  entityType?: string;
  entityId?: string;
  severity?: AuditSeverity;
  /** ISO timestamp — only entries at or after this point */
  since?: string;
  /** ISO timestamp — only entries before this point */
  until?: string;
  /** Maximum entries to return (default: 50) */
  limit?: number;
  /** Entries to skip, for paging (default: 0) */
  offset?: number;
}

export interface AuditActor {
  actorId: string;
  actorType: AuditActorType;
  actorRole: string;
  actorName?: string;
  entries: number;
  lastAt: string;
}

// ============================================================================
// Building an entry
// ============================================================================

const SUMMARY_MAX_LENGTH = 500;
const METADATA_MAX_BYTES = 20_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An actor id that names a connected agent or an API key rather than a person. */
const SERVICE_ACTOR_RE = /^(connection|agent|api):/;

export function resolveActorType(actorId: string, actorRole: string): AuditActorType {
  if (actorRole === 'client') return 'client';
  if (actorRole === 'service' || SERVICE_ACTOR_RE.test(actorId)) return 'service';
  if (actorRole === 'system' || actorId === 'scheduled' || actorId === 'cron') return 'system';
  return 'staff';
}

/**
 * Who the entry is attributed to.
 *
 * The verified principal of the request wins over the call site, unless the
 * call site says the actor is a service or the system: an agent's request and
 * a scheduled job are not the signed-in person's own act even when one exists.
 */
function resolveActor(input: AuditLogInput): { id: string; role: string; email?: string } {
  const claimedType = resolveActorType(input.actorId, input.actorRole);
  if (claimedType === 'service' || claimedType === 'system') {
    return { id: input.actorId, role: input.actorRole };
  }
  const verified = getRequestContext()?.actor;
  if (verified) return verified;
  return { id: input.actorId || 'unknown', role: input.actorRole || 'unknown' };
}

/** Staff names, per isolate. A miss is remembered too, so it is not looked up per entry. */
const NAME_CACHE_MS = 10 * 60 * 1000;
const nameCache = new Map<string, { name: string | null; at: number }>();

async function staffName(actorId: string): Promise<string | null> {
  if (!UUID_RE.test(actorId)) return null;
  const cached = nameCache.get(actorId);
  if (cached && Date.now() - cached.at < NAME_CACHE_MS) return cached.name;
  let name: string | null;
  try {
    const profile = await personnelProfiles.get(actorId);
    const full = [profile?.firstName, profile?.lastName]
      .filter((part) => typeof part === 'string' && part.trim())
      .join(' ')
      .trim();
    name = full || null;
  } catch (err) {
    // The entry is still written, without a name.
    log.error('Could not read the staff record for an audit entry', err);
    return null;
  }
  nameCache.set(actorId, { name, at: Date.now() });
  return name;
}

/** Test seam. */
export function __resetAdminAuditNamesForTests(): void {
  nameCache.clear();
}

function boundedMetadata(
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  if (!metadata) return null;
  try {
    const size = JSON.stringify(metadata).length;
    if (size > METADATA_MAX_BYTES) return { truncated: true, originalBytes: size };
    return metadata;
  } catch {
    return { truncated: true };
  }
}

/** Build the row exactly as it is stored. Exported for the tests. */
export async function toAuditRow(input: AuditLogInput, now: Date): Promise<AuditInsertRow> {
  const actor = resolveActor(input);
  const actorType = resolveActorType(actor.id, actor.role);
  const context = getRequestContext();
  const name = actorType === 'staff' ? await staffName(actor.id) : null;
  const summary = (input.summary || input.action || 'Action recorded').trim();
  return {
    occurred_at: now.toISOString(),
    actor_id: actor.id,
    actor_type: actorType,
    actor_role: actor.role,
    actor_name: name ?? (actorType === 'staff' ? (actor.email ?? null) : null),
    category: input.category,
    action: input.action,
    summary:
      summary.length > SUMMARY_MAX_LENGTH
        ? summary.slice(0, SUMMARY_MAX_LENGTH - 1) + '…'
        : summary,
    severity: input.severity ?? 'info',
    entity_type: input.entityType || null,
    entity_id: input.entityId || null,
    metadata: boundedMetadata(input.metadata),
    route: context?.route ?? null,
    request_id: context?.requestId ?? null,
    restricted: input.restricted === true || context?.restricted === true,
  };
}

function toEntry(row: Omit<AuditInsertRow, 'restricted'> & { id: string }): AdminAuditEntry {
  return {
    id: row.id,
    timestamp: row.occurred_at,
    actorId: row.actor_id,
    actorType: row.actor_type,
    actorRole: row.actor_role,
    actorName: row.actor_name ?? undefined,
    category: row.category as AuditActionCategory,
    action: row.action,
    summary: row.summary,
    severity: row.severity,
    entityType: row.entity_type ?? undefined,
    entityId: row.entity_id ?? undefined,
    metadata: row.metadata ?? undefined,
    route: row.route ?? undefined,
    requestId: row.request_id ?? undefined,
  };
}

/**
 * Keep an un-awaited write alive after the response has gone. Most call sites
 * do not await `record`, and the Edge Runtime may suspend the isolate as soon
 * as the response is returned.
 */
function keepAlive(pending: Promise<unknown>): void {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } })
    .EdgeRuntime;
  if (typeof runtime?.waitUntil === 'function') runtime.waitUntil(pending);
}

// ============================================================================
// The request recorder
// ============================================================================

/**
 * Write-verb requests that are not an action: they change nothing, or the
 * screen sends them without anyone doing anything. Each is `METHOD path`, the
 * path below the function prefix.
 *
 * Exact routes, from a sweep of all 696 write routes on 2026-12-12, and not a
 * word list: `/retirement/:id/calculate` saves its result, `/roa/drafts/:id/generate`
 * stores documents and `/campaigns/:id/test` sends real email, so matching
 * "calculate", "generate" or "test" would hide changes. A read-only route that
 * is missing here is recorded, which is noise; a real change is never dropped.
 */
const NOT_AN_ACTION_RE = new RegExp(
  '^(?:' +
    [
      // Searches, previews, checks and calculations that store nothing.
      'POST /admin/onboarding/validate',
      'POST /ai-intelligence/search-clients',
      'POST /auto-content/sources/discover-feeds',
      'POST /broker-operations/consent/details',
      'POST /communication/groups/preview',
      'POST /form-templates/[^/]+/preview',
      'POST /ina/investment/client/[^/]+/calculate',
      'POST /prefill/(?:resolve|normalize-intake)',
      'POST /quality-issues/events/search',
      'POST /social-media-ai/refresh-image-url',
      'POST .*/auto-populate',
      // A question to a model and its answer; nothing else is stored.
      'POST /advice-engine/ai/(?:chat|analyze)',
      'POST /publications-ai/generate(?:-article)?',
      'POST /transcription/transcribe',
      'POST .*/chat(?:/stream)?',
      'POST .*/sessions/[^/]+/send',
      // Sent by the screen itself: read receipts, the browser error reporter
      // and the two-second autosave of a record-of-advice draft.
      'POST /communication/read/[^/]+',
      'POST /esign/me/notifications/.*',
      'POST /quality-issues/runtime-client.*',
      'PUT /advice-engine/roa/drafts/[^/]+',
    ].join('|') +
    ')$',
);

const FUNCTION_PREFIX_RE = /^\/make-server-91ed8379/;
const UUID_IN_PATH_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Record a staff request that no handler recorded itself.
 *
 * About a third of the route files call `record`; the rest changed things
 * without a trace. `create-app.ts` calls this after every request, inside the
 * request's context. It writes one entry when the request was a POST, PUT,
 * PATCH or DELETE that succeeded, was verified as someone who is not a client,
 * and has no entry yet. The summary is built from the path's own words
 * (`PATCH /clients/<id>/profile` is "Clients: update profile"); ids stay in
 * `route` and `entityId`, and nothing is read from the body.
 */
export function recordStaffRequest(
  method: string,
  fullPath: string,
  status: number,
  context: RequestContext,
): void {
  const actor = context.actor;
  const path = fullPath.replace(FUNCTION_PREFIX_RE, '');
  if (
    !actor ||
    actor.role === 'client' ||
    context.audited ||
    status >= 400 ||
    !/^(POST|PUT|PATCH|DELETE)$/.test(method) ||
    NOT_AN_ACTION_RE.test(`${method} ${path}`)
  ) {
    return;
  }
  const [area = 'unknown', ...rest] = path.split('/').filter(Boolean);
  const words = rest.filter((part) => /^[a-z][a-z-]{1,30}$/.test(part));
  if (method === 'DELETE') words.unshift('delete');
  else if (method !== 'POST') words.unshift('update');
  else if (words.length === 0) words.push('add');
  const label = `${area}: ${words.join(' ')}`.replace(/-/g, ' ');
  void AdminAuditService.record({
    actorId: actor.id,
    actorRole: actor.role,
    category: 'activity',
    action: `request_${method.toLowerCase()}`,
    summary: label.charAt(0).toUpperCase() + label.slice(1),
    entityType: area,
    entityId: path.match(UUID_IN_PATH_RE)?.[0],
    metadata: { status },
  });
}

// ============================================================================
// Service
// ============================================================================

export const AdminAuditService = {
  /**
   * Record an action in the audit trail. Call it after the change succeeded.
   *
   * Never throws: the action has already happened, and failing it because the
   * record of it could not be written would be worse than the missing record.
   * A failed write is logged as an error.
   */
  record(input: AuditLogInput): Promise<AdminAuditEntry> {
    const context = getRequestContext();
    // The request has an entry now, so the request recorder adds no second one.
    if (context) context.audited = true;
    const pending = (async () => {
      const now = new Date();
      let row: AuditInsertRow;
      try {
        row = await toAuditRow(input, now);
      } catch (err) {
        log.error('Failed to build audit entry (non-blocking)', err);
        row = {
          occurred_at: now.toISOString(),
          actor_id: input.actorId || 'unknown',
          actor_type: resolveActorType(input.actorId, input.actorRole),
          actor_role: input.actorRole || 'unknown',
          actor_name: null,
          category: input.category,
          action: input.action,
          summary: input.summary,
          severity: input.severity ?? 'info',
          entity_type: input.entityType || null,
          entity_id: input.entityId || null,
          metadata: null,
          route: null,
          request_id: null,
          restricted: input.restricted === true || context?.restricted === true,
        };
      }
      try {
        await insertAuditRow(row);
        log.info('Audit entry recorded', { action: input.action, category: input.category });
      } catch (err) {
        log.error('Failed to persist audit entry (non-blocking)', err);
      }
      return toEntry({ ...row, id: `${row.occurred_at}:${row.actor_id}` });
    })();
    keepAlive(pending);
    return pending;
  },

  /**
   * One page of the audit trail, newest first, with the total that matches.
   * Throws when the database cannot be read, so the screen can say so rather
   * than show an empty log.
   */
  async page(
    filters: AuditQueryFilters = {},
  ): Promise<{ entries: AdminAuditEntry[]; total: number }> {
    const { rows, total } = await pageAuditRows({
      search: filters.search,
      category: filters.category,
      severity: filters.severity,
      actorId: filters.actorId,
      entityType: filters.entityType,
      entityId: filters.entityId,
      from: filters.since,
      to: filters.until,
      limit: filters.limit ?? 50,
      offset: filters.offset ?? 0,
    });
    return { entries: rows.map((row: AuditPageRow) => toEntry(row)), total };
  },

  /** The newest entries that match, for callers that show a short list. */
  async query(filters: AuditQueryFilters = {}): Promise<AdminAuditEntry[]> {
    try {
      return (await this.page(filters)).entries;
    } catch (err) {
      log.error('Failed to query audit entries', err);
      return [];
    }
  },

  /** Everyone with an entry on the audit trail, for the person filter. */
  async actors(): Promise<AuditActor[]> {
    const rows = await listAuditActors();
    return rows.map((row) => ({
      actorId: row.actor_id,
      actorType: row.actor_type,
      actorRole: row.actor_role,
      actorName: row.actor_name ?? undefined,
      entries: Number(row.entries),
      lastAt: row.last_at,
    }));
  },
};
