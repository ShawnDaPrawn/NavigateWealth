/**
 * What an admin sees of one client's push notifications, on the client
 * profile's Security tab.
 *
 *   GET  /notifications/admin/users/:userId/push
 *        The client's active devices (never a token), their newest delivery
 *        attempts, and the newest outbox rows (what their emails asked for).
 *   POST /notifications/admin/users/:userId/push/devices/:deviceId/revoke
 *        Stop sending to one of the client's devices (reason 'admin').
 *
 * Behind the session guard and then `adminGuard` (by default the main
 * function's `requireAdmin`: admin or super-admin). Every read and the revoke
 * are scoped to the user id in the path, and the revoke also to that user's
 * own device, so a device id from another client does nothing.
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import { isPushPlatform, pushKindLabel } from '../../../shared/notifications/pushKinds.ts';
import type { PushStore } from './push-store.ts';

export const ADMIN_HISTORY_LIMIT = 30;
export const ADMIN_OUTBOX_LIMIT = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AdminRouteDeps {
  store: () => PushStore;
}

export function registerAdminRoutes(
  app: Hono,
  adminGuard: MiddlewareHandler,
  deps: AdminRouteDeps,
): void {
  app.use('/notifications/admin/*', adminGuard);

  app.get('/notifications/admin/users/:userId/push', async (c) => {
    const userId = c.req.param('userId');
    if (!UUID.test(userId)) {
      return c.json({ error: 'Unknown user', code: 'VALIDATION_FAILED' }, 400);
    }
    const store = deps.store();
    const [devices, history, outbox] = await Promise.all([
      store.adminDevices(userId),
      store.recentLog(userId, ADMIN_HISTORY_LIMIT),
      store.recentOutbox(userId, ADMIN_OUTBOX_LIMIT),
    ]);
    return c.json({
      devices: devices.map((d) => ({
        id: d.id,
        platform: isPushPlatform(d.platform) ? d.platform : 'web',
        label: d.label,
        createdAt: d.created_at,
        lastSeenAt: d.last_seen_at,
        lastSuccessAt: d.last_success_at,
        failureCount: d.failure_count,
      })),
      history: history.map((h) => ({
        createdAt: h.created_at,
        kind: h.kind,
        label: pushKindLabel(h.kind),
        status: h.status,
        platform: h.platform,
        error: h.error,
      })),
      outbox: outbox.map((o) => ({
        createdAt: o.created_at,
        kind: o.kind,
        label: pushKindLabel(o.kind),
        status: o.status,
        result: o.result,
      })),
    });
  });

  app.post('/notifications/admin/users/:userId/push/devices/:deviceId/revoke', async (c) => {
    const userId = c.req.param('userId');
    const deviceId = c.req.param('deviceId');
    if (!UUID.test(userId) || !UUID.test(deviceId)) {
      return c.json({ error: 'Unknown device', code: 'VALIDATION_FAILED' }, 400);
    }
    const removed = await deps.store().revokeOwnDevice(userId, { id: deviceId }, 'admin');
    if (!removed) return c.json({ error: 'No such active device', code: 'NOT_FOUND' }, 404);
    return c.json({ removed: true });
  });
}
