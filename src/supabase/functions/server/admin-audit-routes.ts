/**
 * Admin Audit Routes
 *
 * Read-only endpoints for the audit trail screen. There is no route that
 * writes, edits or deletes an entry: entries are written by
 * `AdminAuditService.record` from the routes that perform the action, and the
 * table is append-only.
 *
 * All routes require admin authentication.
 *
 * Static routes are registered before parameterised routes (§14.2).
 */

import { Hono } from 'npm:hono';
import { requireAdmin } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';

import { AdminAuditService, AUDIT_CATEGORIES, AUDIT_SEVERITIES } from './admin-audit-service.ts';
import type { AuditActionCategory, AuditSeverity } from './admin-audit-service.ts';

const app = new Hono();

const DEFAULT_PAGE_SIZE = 50;
/** One request returns at most this many entries; the export pages through. */
const MAX_PAGE_SIZE = 500;
const MAX_SEARCH_LENGTH = 200;
const MAX_ID_LENGTH = 200;

function boundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

/** An ISO timestamp, or undefined when the value is missing or not a date. */
function isoOrUndefined(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const time = Date.parse(raw);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

function textOrUndefined(raw: string | undefined, maxLength: number): string | undefined {
  const value = raw?.trim();
  return value ? value.slice(0, maxLength) : undefined;
}

// Health check
app.get('/', (c) => c.json({ service: 'admin-audit', status: 'active' }));

/**
 * GET /admin-audit/actors
 *
 * Everyone with an entry on the audit trail, busiest first. Feeds the person
 * filter.
 */
app.get(
  '/actors',
  requireAdmin,
  asyncHandler(async (c) => {
    const actors = await AdminAuditService.actors();
    return c.json({ success: true, actors });
  }),
);

/**
 * GET /admin-audit/log
 *
 * One page of entries, newest first, and the total that match.
 *
 * Query params (all optional):
 *   search      - matches the summary, action, person, entity type and id
 *   category    - one action category
 *   severity    - info | warning | critical
 *   actor       - an actor id from /actors
 *   entityType  - e.g. article
 *   entityId    - the record's id
 *   from, since - ISO timestamp, entries at or after it
 *   to          - ISO timestamp, entries before it
 *   limit       - page size (default 50, at most 500)
 *   offset      - entries to skip (default 0)
 *
 * An unknown category or severity is ignored rather than refused, so an old
 * link still opens.
 */
app.get(
  '/log',
  requireAdmin,
  asyncHandler(async (c) => {
    const rawCategory = c.req.query('category');
    const rawSeverity = c.req.query('severity');
    const category = (AUDIT_CATEGORIES as readonly string[]).includes(rawCategory ?? '')
      ? (rawCategory as AuditActionCategory)
      : undefined;
    const severity = (AUDIT_SEVERITIES as readonly string[]).includes(rawSeverity ?? '')
      ? (rawSeverity as AuditSeverity)
      : undefined;
    const limit = boundedInt(c.req.query('limit'), DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
    const offset = boundedInt(c.req.query('offset'), 0, 0, Number.MAX_SAFE_INTEGER);

    const { entries, total } = await AdminAuditService.page({
      search: textOrUndefined(c.req.query('search'), MAX_SEARCH_LENGTH),
      category,
      severity,
      actorId: textOrUndefined(c.req.query('actor'), MAX_ID_LENGTH),
      entityType: textOrUndefined(c.req.query('entityType'), MAX_ID_LENGTH),
      entityId: textOrUndefined(c.req.query('entityId'), MAX_ID_LENGTH),
      since: isoOrUndefined(c.req.query('from') ?? c.req.query('since')),
      until: isoOrUndefined(c.req.query('to')),
      limit,
      offset,
    });

    return c.json({ success: true, count: entries.length, total, limit, offset, entries });
  }),
);

export default app;
