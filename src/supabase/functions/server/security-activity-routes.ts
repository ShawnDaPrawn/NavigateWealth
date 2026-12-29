/**
 * Security activity log routes (Phase 5 decomposition).
 * ======================================================
 *
 * Routes owned here:
 *   GET /:userId/activity — a person's security log
 *
 * It is read-only on purpose: the entries are written by the routes that do
 * what they tell of, so nobody can add one from outside.
 *
 * @module server/security-activity-routes
 */
import { Hono } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { requireAuth } from './auth-mw.ts';
import { resolveAdminDisplayNames } from './communication-service-helpers.ts';
import { logSafeError, ensureSelfOrAdmin, type ActivityLogEntry } from './security-shared.ts';

const app = new Hono();
const log = createModuleLogger('security');

/** What only the person themselves can do: sign in or out, and ask for or enter a code. */
const OWN_ACTS = new Set([
  'login_success',
  'logout',
  '2fa_code_sent',
  '2fa_verified',
  '2fa_verification_failed',
]);

/** The account that did what an entry tells of, where that was kept. */
function doerOf({ metadata }: ActivityLogEntry): string | undefined {
  const id = metadata?.actorId ?? metadata?.adminId ?? metadata?.requestedByUserId;
  return typeof id === 'string' ? id : undefined;
}

/** The entries as staff read them: `by` is a colleague's name, the client or the system. */
async function withDoers(userId: string, entries: ActivityLogEntry[]) {
  const ids = entries.map(doerOf).filter((id) => id !== undefined && id !== userId);
  const names = await resolveAdminDisplayNames(ids as string[]);
  return entries.map((entry) => {
    const id = doerOf(entry);
    if (id && id !== userId) return { ...entry, by: names.get(id) };
    if (id || OWN_ACTS.has(entry.type)) return { ...entry, by: 'Client' };
    return entry.metadata?.trigger ? { ...entry, by: 'System' } : entry;
  });
}

/**
 * GET /security/:userId/activity
 * Staff are told who did what. The person themselves gets the entry without its
 * details, which hold what staff wrote down and their account ids.
 */
app.get('/:userId/activity', requireAuth, async (c) => {
  try {
    const userId = c.req.param('userId')!;
    const limit = parseInt(c.req.query('limit') || '50');
    const denied = ensureSelfOrAdmin(c, userId);
    if (denied) return denied;

    log.info(`📊 Fetching activity logs for user: ${userId}`);

    // Get activity logs from KV store
    const logs = await kv.getByPrefix(`activity:${userId}:`);

    // Sort by timestamp descending and limit
    const sortedLogs = (logs as ActivityLogEntry[])
      .filter((log) => log && log.id)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, limit);

    log.info(`✅ Found ${sortedLogs.length} activity logs for user ${userId}`);

    return c.json({
      success: true,
      count: sortedLogs.length,
      logs:
        c.get('userId') === userId
          ? sortedLogs.map(({ metadata: _forStaff, ...entry }) => entry)
          : await withDoers(userId, sortedLogs),
    });
  } catch (error) {
    const errorMsg = logSafeError('Error fetching activity logs', error);
    return c.json({ success: false, error: errorMsg }, 500);
  }
});

export default app;
