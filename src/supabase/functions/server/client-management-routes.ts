/**
 * Client Management Module - Routes
 *
 * Comprehensive client management:
 * - View all clients with profiles
 * - Update client information
 * - Client documents
 * - Client communication history
 * - Account suspension/unsuspension
 *
 * Updated Phase 3 - Increment 3.3: Added comprehensive validation
 */

import { Hono, type Context, type Next } from 'npm:hono';
import { requireAdmin } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { requireCronAuth } from './cron-auth.ts';
import { ClientsService } from './client-management-service.ts';
import { ensureCanAdministerTarget } from './security-shared.ts';
import { runClientCleanup, getLastClientCleanupRun } from './client-cleanup-service.ts';
import { runClientRetentionSweep } from './client-retention-service.ts';
import { AdminAuditService } from './admin-audit-service.ts';
import { NetWorthSnapshotService } from './net-worth-snapshot-service.ts';
import {
  ClientIdParamSchema,
  ClientListQuerySchema,
  UpdateClientSchema,
  UpdateClientProfileSchema,
  SuspendClientSchema,
  CloseAccountSchema,
  ReinstateAccountSchema,
} from './client-management-validation.ts';

const app = new Hono();
const log = createModuleLogger('clients');
const service = new ClientsService();
const snapshotService = new NetWorthSnapshotService();

/** For what changes the account itself: any id can stand in the address, a colleague's too. */
async function aClientsAccount(c: Context, next: Next) {
  const refused = await ensureCanAdministerTarget(c, c.req.param('id')!);
  if (refused) return refused;
  await next();
}

// ============================================================================
// DATA MAINTENANCE & CLEANUP
// (Registered before parameterized /:id routes to prevent path collisions)
// ============================================================================

/**
 * GET /clients/cron/status
 * Returns the last live client cleanup run summary.
 * Used by the cron processor hook for idempotency checks.
 */
app.get(
  '/cron/status',
  // Admin only: the only caller is the admin dashboard's maintenance hook.
  requireAdmin,
  asyncHandler(async (c) => {
    const lastRun = await getLastClientCleanupRun();
    const today = new Date().toISOString().slice(0, 10);
    const alreadyRanToday = lastRun?.timestamp ? lastRun.timestamp.slice(0, 10) === today : false;
    return c.json({ success: true, alreadyRanToday, lastRun });
  }),
);

/**
 * POST /clients/cron/cleanup
 * Cron-safe endpoint for scheduled client profile cleanup.
 * Auth: requireCronAuth (cron-auth.ts) — Vault-backed shared token, with the
 * service-role / super-admin bearer kept for manual runs. The inline
 * comparison this replaced used raw `!==`, not a constant-time compare.
 * Runs in live mode (dryRun=false).
 */
app.post(
  '/cron/cleanup',
  requireCronAuth,
  asyncHandler(async (c) => {
    log.info('CRON: Starting scheduled client profile cleanup');

    const result = await runClientCleanup(false);

    log.info('CRON: Client cleanup complete', {
      orphansClosed: result.orphanedProfilesClosed,
      deletedBackfilled: result.deletedStatusBackfilled,
      suspendedBackfilled: result.suspendedStatusBackfilled,
      durationMs: result.durationMs,
    });

    return c.json({
      success: true,
      dryRun: false,
      ...result,
    });
  }),
);

/**
 * GET /clients/retention/assess
 * POPIA/FAIS retention report. Reads only — never erases.
 *
 * Returns which closed relationships are past the 7-year boundary, which are
 * still inside it, and which cannot be assessed because their closure date is
 * missing or unreadable. Safe to call at any time and safe to schedule.
 */
app.get(
  '/retention/assess',
  requireAdmin,
  asyncHandler(async (c) => {
    const result = await runClientRetentionSweep();

    if (result.eligible.length > 0 || result.blocked.length > 0) {
      log.info('Retention sweep found records needing attention', {
        eligible: result.eligible.length,
        blocked: result.blocked.length,
      });
    }

    return c.json({ success: true, ...result });
  }),
);

/**
 * POST /clients/retention/purge
 * Erase closed relationships past their 7-year window. IRREVERSIBLE.
 *
 * Admin-triggered on purpose, and deliberately NOT wired to cron.
 *
 * The assess endpoint above is the one that is safe to schedule. This one
 * destroys client records permanently and forecloses the reinstatement path
 * that `deleteClient()` preserves via `security.previousAccountStatus`, so it
 * runs when a person decides it should. That is a defensible position today —
 * the oldest closure in production is 2026-02-16, so nothing is eligible until
 * February 2033 and there is nothing yet to automate.
 *
 * It will stop being defensible as that date approaches: a purge nobody
 * remembers to run is how the obligation gets missed, which is the failure this
 * whole item exists to prevent. Revisit before 2032 and decide then whether an
 * unattended erasure is acceptable, with the assess report as the early
 * warning in the meantime.
 *
 * Requires `{ "confirm": "erase" }` in the body. A purge should not be one
 * mistyped URL away.
 */
app.post(
  '/retention/purge',
  requireAdmin,
  asyncHandler(async (c) => {
    const body = await c.req.json().catch(() => ({}) as Record<string, unknown>);

    if (body?.confirm !== 'erase') {
      return c.json(
        {
          success: false,
          error: 'Confirmation required',
          detail: 'Send {"confirm":"erase"} to run an irreversible retention purge.',
        },
        400,
      );
    }

    const result = await runClientRetentionSweep({ apply: true });

    log.info('Retention purge executed', {
      erased: result.erased.length,
      keysRemoved: result.keysRemoved,
      blocked: result.blocked.length,
      cappedAtLimit: result.cappedAtLimit,
    });

    return c.json({ success: true, ...result });
  }),
);

/**
 * POST /clients/maintenance/cleanup
 * Run orphaned profile cleanup.
 *
 * Scans all KV profile entries and reconciles:
 * - Orphaned profiles (auth account deleted) → marked as closed
 * - security.deleted without matching accountStatus → backfilled
 * - security.suspended without matching accountStatus → backfilled
 *
 * Accepts optional JSON body: { dryRun: true } to preview without mutations.
 * Admin-only. Returns a full audit summary.
 */
app.post(
  '/maintenance/cleanup',
  requireAdmin,
  asyncHandler(async (c) => {
    const adminUserId = c.get('userId') as string;

    let dryRun = false;
    try {
      const body = await c.req.json();
      dryRun = body?.dryRun === true;
    } catch {
      // No body or invalid JSON — default to live run
    }

    log.info('Admin: Starting client cleanup', { adminUserId, dryRun });

    const result = await runClientCleanup(dryRun);

    log.success('Client cleanup complete', {
      adminUserId,
      dryRun,
      orphansClosed: result.orphanedProfilesClosed,
      deletedBackfilled: result.deletedStatusBackfilled,
      suspendedBackfilled: result.suspendedStatusBackfilled,
      durationMs: result.durationMs,
    });

    return c.json({
      success: true,
      dryRun,
      ...result,
    });
  }),
);

// ============================================================================
// CLIENT LIST & DETAILS
// ============================================================================

/**
 * GET /admin/clients
 * Get all clients with their profiles
 */
app.get(
  '/',
  requireAdmin,
  asyncHandler(async (c) => {
    const adminUserId = c.get('userId') as string;
    const query = c.req.query();

    // Validate query parameters
    const validated = ClientListQuerySchema.parse(query);

    const filters = {
      status: validated.status,
      accountType: validated.accountType,
      search: validated.search,
      page: validated.offset ? Math.floor(validated.offset / validated.limit) + 1 : 1,
      perPage: validated.limit,
    };

    log.info('Admin: Fetching clients', { adminUserId, filters });

    const result = await service.getClientsPaginated(filters);

    return c.json(result);
  }),
);

/**
 * GET /admin/clients/:id
 * Get specific client by ID
 */
app.get(
  '/:id',
  requireAdmin,
  asyncHandler(async (c) => {
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());

    log.info('Admin: Fetching client', { clientId });

    const client = await service.getClientById(clientId);

    return c.json({ client });
  }),
);

/**
 * PUT /admin/clients/:id
 * Update client information
 */
app.put(
  '/:id',
  requireAdmin,
  aClientsAccount,
  asyncHandler(async (c) => {
    const adminUserId = c.get('userId') as string;
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());
    const body = await c.req.json();

    // Validate update data
    const updates = UpdateClientSchema.parse(body);

    log.info('Admin: Updating client', { adminUserId, clientId });

    const client = await service.updateClient(
      clientId,
      updates as Partial<import('./client-management-types.ts').Client>,
    );

    log.success('Client updated', { adminUserId, clientId });

    return c.json({ client });
  }),
);

/**
 * DELETE /admin/clients/:id
 * Delete/archive client
 */
app.delete(
  '/:id',
  requireAdmin,
  aClientsAccount,
  asyncHandler(async (c) => {
    const adminUserId = c.get('userId') as string;
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());

    log.warn('Admin: Deleting client', { adminUserId, clientId });

    await service.deleteClient(clientId);

    // Record audit trail (non-blocking — §12.2)
    const adminRole = (c.get('userRole') as string | undefined) || 'admin';
    AdminAuditService.record({
      actorId: adminUserId,
      actorRole: adminRole,
      category: 'client_lifecycle',
      action: 'client_deleted',
      summary: `Client soft-deleted`,
      severity: 'critical',
      entityType: 'client',
      entityId: clientId,
    }).catch(() => {});

    return c.json({ success: true, message: 'Client deleted' });
  }),
);

// ============================================================================
// CLIENT PROFILE
// ============================================================================

/**
 * GET /admin/clients/:id/profile
 * Get detailed client profile
 */
app.get(
  '/:id/profile',
  requireAdmin,
  asyncHandler(async (c) => {
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());

    const profile = await service.getClientProfile(clientId);

    return c.json({ profile });
  }),
);

/**
 * PUT /admin/clients/:id/profile
 * Update client profile
 */
app.put(
  '/:id/profile',
  requireAdmin,
  asyncHandler(async (c) => {
    const adminUserId = c.get('userId') as string;
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());
    const body = await c.req.json();

    // Validate profile data
    const profileData = UpdateClientProfileSchema.parse(body);

    log.info('Admin: Updating client profile', { adminUserId, clientId });

    const profile = await service.updateClientProfile(
      clientId,
      profileData as unknown as Partial<import('./client-management-types.ts').ClientProfile>,
    );

    // Phase 4: Auto-snapshot net worth after profile save (fire-and-forget, §13)
    snapshotService.autoSnapshotFromKV(clientId, 'profile-save').catch(() => {});

    return c.json({ profile });
  }),
);

// ============================================================================
// CLIENT DOCUMENTS
// ============================================================================

/**
 * GET /admin/clients/:id/documents
 * Get all documents for client
 */
app.get(
  '/:id/documents',
  requireAdmin,
  asyncHandler(async (c) => {
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());

    const documents = await service.getClientDocuments(clientId);

    return c.json({ documents });
  }),
);

// ============================================================================
// CLIENT COMMUNICATION
// ============================================================================

/**
 * GET /admin/clients/:id/communication
 * Get communication history for client
 */
app.get(
  '/:id/communication',
  requireAdmin,
  asyncHandler(async (c) => {
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());

    const communications = await service.getClientCommunication(clientId);

    return c.json({ communications });
  }),
);

// ============================================================================
// ACCOUNT SECURITY & STATUS
// ============================================================================

/**
 * GET /admin/clients/:id/security
 * Get client security status
 */
app.get(
  '/:id/security',
  requireAdmin,
  asyncHandler(async (c) => {
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());

    const security = await service.getClientSecurity(clientId);

    return c.json({ security });
  }),
);

/**
 * POST /admin/clients/:id/suspend
 * Suspend client account
 */
app.post(
  '/:id/suspend',
  requireAdmin,
  aClientsAccount,
  asyncHandler(async (c) => {
    const adminUserId = c.get('userId') as string;
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());
    const body = await c.req.json();

    // Validate suspension reason
    const { reason } = SuspendClientSchema.parse(body);

    log.warn('Admin: Suspending client', { adminUserId, clientId, reason });

    const result = await service.suspendClient(clientId, adminUserId, reason);

    log.success('Client suspended', { adminUserId, clientId });

    // Record audit trail (non-blocking — §12.2)
    const adminRole = (c.get('userRole') as string | undefined) || 'admin';
    AdminAuditService.record({
      actorId: adminUserId,
      actorRole: adminRole,
      category: 'client_lifecycle',
      action: 'client_suspended',
      summary: `Client account suspended`,
      severity: 'warning',
      entityType: 'client',
      entityId: clientId,
      metadata: { reason },
    }).catch(() => {});

    return c.json(result);
  }),
);

/**
 * POST /admin/clients/:id/unsuspend
 * Unsuspend client account
 */
app.post(
  '/:id/unsuspend',
  requireAdmin,
  aClientsAccount,
  asyncHandler(async (c) => {
    const adminUserId = c.get('userId') as string;
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());

    log.info('Admin: Unsuspending client', { adminUserId, clientId });

    const result = await service.unsuspendClient(clientId, adminUserId);

    log.success('Client unsuspended', { adminUserId, clientId });

    // Record audit trail (non-blocking — §12.2)
    const adminRole2 = (c.get('userRole') as string | undefined) || 'admin';
    AdminAuditService.record({
      actorId: adminUserId,
      actorRole: adminRole2,
      category: 'client_lifecycle',
      action: 'client_unsuspended',
      summary: `Client account unsuspended`,
      severity: 'info',
      entityType: 'client',
      entityId: clientId,
    }).catch(() => {});

    return c.json(result);
  }),
);

// ============================================================================
// ACCOUNT LIFECYCLE (CLOSE / REINSTATE)
// ============================================================================

/**
 * POST /admin/clients/:id/close
 * Close client account (soft-delete with full audit trail).
 *
 * Per Guidelines §12.3: Sets deleted + suspended on security entry,
 * sets accountStatus = 'closed' on profile. Auth account retained
 * for compliance.
 */
app.post(
  '/:id/close',
  requireAdmin,
  aClientsAccount,
  asyncHandler(async (c) => {
    const adminUserId = c.get('userId') as string;
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());
    const body = await c.req.json();

    const { reason } = CloseAccountSchema.parse(body);

    log.warn('Admin: Closing client account', { adminUserId, clientId, reason });

    const result = await service.closeAccount(clientId, adminUserId, reason);

    if (result.success) {
      log.success('Client account closed', { adminUserId, clientId });

      // Record audit trail (non-blocking — §12.2)
      const adminRole = (c.get('userRole') as string | undefined) || 'admin';
      AdminAuditService.record({
        actorId: adminUserId,
        actorRole: adminRole,
        category: 'client_lifecycle',
        action: 'client_account_closed',
        summary: `Client account closed`,
        severity: 'critical',
        entityType: 'client',
        entityId: clientId,
        metadata: { reason },
      }).catch(() => {});
    }

    return c.json(result, result.success ? 200 : 400);
  }),
);

/**
 * POST /admin/clients/:id/reinstate
 * Reinstate a previously closed client account.
 *
 * Reverses the soft-delete, restoring the previous accountStatus.
 * If the account was suspended before closure, it remains suspended.
 */
app.post(
  '/:id/reinstate',
  requireAdmin,
  aClientsAccount,
  asyncHandler(async (c) => {
    const adminUserId = c.get('userId') as string;
    const { id: clientId } = ClientIdParamSchema.parse(c.req.param());

    let note: string | undefined;
    try {
      const body = await c.req.json();
      const validated = ReinstateAccountSchema.parse(body);
      note = validated.note;
    } catch {
      // No body or invalid JSON — proceed without note
    }

    log.info('Admin: Reinstating client account', { adminUserId, clientId });

    const result = await service.reinstateAccount(clientId, adminUserId, note);

    if (result.success) {
      log.success('Client account reinstated', { adminUserId, clientId });

      // Record audit trail (non-blocking — §12.2)
      const adminRole = (c.get('userRole') as string | undefined) || 'admin';
      AdminAuditService.record({
        actorId: adminUserId,
        actorRole: adminRole,
        category: 'client_lifecycle',
        action: 'client_account_reinstated',
        summary: `Client account reinstated`,
        severity: 'warning',
        entityType: 'client',
        entityId: clientId,
        metadata: { note },
      }).catch(() => {});
    }

    return c.json(result, result.success ? 200 : 400);
  }),
);

export default app;
