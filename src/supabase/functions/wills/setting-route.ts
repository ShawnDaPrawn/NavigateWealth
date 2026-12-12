/**
 * GET  /wills/status     whether the will builder is on for clients
 * GET  /wills/setting    the setting, and who last changed it
 * POST /wills/setting    switches it on or off
 *
 * The status answers without a session and says one thing, `enabled`: the
 * portal and the quote page use it to decide whether to offer the builder at
 * all. It is a convenience for the screen. The gate in front of the routes
 * reads the setting itself on every request (`client-gate.ts`).
 *
 * The other two are for admins. Each change is written to the audit trail.
 */
import type { Hono } from 'npm:hono';

import { AdminAuditService, type AuditLogInput } from '../server/admin-audit-service.ts';
import { caller, notSignedIn } from './caller.ts';
import { adminOnly } from './client-gate.ts';
import type { WillBuilderSettingStore } from './setting.ts';

export interface SettingRouteOptions {
  setting: WillBuilderSettingStore;
  /** The audit trail. A test collects what is written to it. */
  record?: (entry: AuditLogInput) => unknown;
  /** The time in milliseconds. A test moves it. */
  now?: () => number;
}

/** Public on purpose: register it above the guard. */
export function registerStatusRoute(app: Hono, setting: WillBuilderSettingStore): void {
  app.get('/wills/status', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ enabled: (await setting.read()).enabled });
  });
}

export function registerSettingRoutes(app: Hono, options: SettingRouteOptions): void {
  const { setting } = options;
  const record = options.record ?? ((entry) => AdminAuditService.record(entry));
  const now = options.now ?? (() => Date.now());

  app.get('/wills/setting', adminOnly, async (c) => c.json(await setting.read()));

  app.post('/wills/setting', adminOnly, async (c) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);

    const body = (await c.req.json().catch(() => null)) as { enabled?: unknown } | null;
    if (typeof body?.enabled !== 'boolean') {
      return c.json({ error: 'Send enabled as true or false', code: 'INVALID_SETTING' }, 400);
    }

    const before = await setting.read();
    const after = await setting.write(body.enabled, who.id, new Date(now()).toISOString());
    if (before.enabled !== after.enabled) {
      record({
        actorId: who.id,
        actorRole: 'admin',
        category: 'configuration',
        action: after.enabled ? 'will_builder_enabled' : 'will_builder_disabled',
        summary: after.enabled
          ? 'Switched the will builder on for clients'
          : 'Switched the will builder off for clients',
        severity: 'warning',
        entityType: 'feature_setting',
        entityId: 'will_builder',
      });
    }
    return c.json(after);
  });
}
