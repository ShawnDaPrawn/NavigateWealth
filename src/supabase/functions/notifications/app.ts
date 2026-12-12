/**
 * The `notifications` function's Hono app: the shared function shell
 * (`../server/function-shell.ts`), then the guard, then the routes.
 *
 * WHY A FUNCTION OF ITS OWN
 * -------------------------
 * The main function is at its deploy size limit (docs/STATUS.md, "Standing
 * constraints"), so push lives here, the way the will builder lives in
 * `wills`. Nothing under `../server` may import this folder
 * (`notifications-function-graph.test.ts`). This folder may import from
 * `../server`: it uses the same sign-in checks and CORS list, so the two
 * functions cannot disagree about who a caller is.
 *
 * WHO MAY CALL IT
 * ---------------
 * The health probe is the only route that answers without a session or a
 * token. The dispatch route is called by Postgres with the cron token
 * (`dispatch-route.ts`), and is registered above the session guard for that
 * reason, behind its own. Every other route passes `guard` first: by default the main function's
 * `requireAuth`, which also applies the account-state checks, so a suspended
 * or closed account cannot register a device. `supabase/config.toml` leaves
 * the gateway's own JWT check off for this function, as it does for the
 * others, so this guard is the boundary. A new route goes below the `app.use`
 * that installs it, never above.
 *
 * See docs/architecture/push-notifications.md.
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import { requireAdmin, requireAuth } from '../server/auth-mw.ts';
import { requireCronAuth } from '../server/cron-auth.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import { createModuleLogger } from '../server/stderr-logger.ts';
import { registerAdminRoutes } from './admin-routes.ts';
import { registerDeviceRoutes } from './device-routes.ts';
import { registerDispatchRoute } from './dispatch-route.ts';
import { createFcmSender, type FcmSender } from './fcm.ts';
import { readServiceAccount, readWebConfig, type WebPushConfig } from './push-config.ts';
import { createSupabasePushStore, type PushStore } from './push-store.ts';

/** Reported by the health probe. */
export const NOTIFICATIONS_VERSION = '1.0.0';

/** Supabase routes every request to this function under its name. */
export const NOTIFICATIONS_PREFIX = '/notifications';

/** A token registration is a few kilobytes at most. */
export const NOTIFICATIONS_BODY_LIMIT_BYTES = 16 * 1024;

export interface NotificationsAppOptions {
  /** Who may use the device routes. Defaults to any signed-in user. */
  guard?: MiddlewareHandler;
  /** Who may use the admin routes, after `guard`. Defaults to admins. */
  adminGuard?: MiddlewareHandler;
  /** Who may ask for a dispatch. Defaults to the scheduled jobs' cron token. */
  cronGuard?: MiddlewareHandler;
  store?: () => PushStore;
  /** Null when push is not configured. */
  sender?: () => FcmSender | null;
  webConfig?: () => WebPushConfig | null;
}

const log = createModuleLogger('notifications');

/**
 * The sender, built once per isolate from the service account secret. A
 * missing secret is looked for again on the next call rather than remembered,
 * so setting it needs no redeploy.
 */
function defaultSender(): () => FcmSender | null {
  let sender: FcmSender | null = null;
  return () => {
    if (sender) return sender;
    const account = readServiceAccount();
    if (!account) return null;
    sender = createFcmSender(account);
    return sender;
  };
}

function defaultStore(): () => PushStore {
  let store: PushStore | null = null;
  return () => (store ??= createSupabasePushStore());
}

export function createNotificationsApp(options: NotificationsAppOptions = {}): Hono {
  const guard = options.guard ?? requireAuth;

  const app = createFunctionShell({
    service: 'notifications',
    prefix: NOTIFICATIONS_PREFIX,
    version: NOTIFICATIONS_VERSION,
    bodyLimitBytes: NOTIFICATIONS_BODY_LIMIT_BYTES,
    allowMethods: ['GET', 'POST'],
    logTag: '[NOTIFICATIONS]',
  });

  const store = options.store ?? defaultStore();
  const sender = options.sender ?? defaultSender();
  const warn = (message: string, detail?: Record<string, unknown>) => log.warn(message, detail);

  // The one route above the session guard: Postgres calls it, with the cron
  // token and no session. Its own guard refuses everything else.
  registerDispatchRoute(app, options.cronGuard ?? requireCronAuth, { store, sender, log: warn });

  // Everything registered from here on is behind the session guard.
  app.use(`${NOTIFICATIONS_PREFIX}/*`, guard);
  registerDeviceRoutes(app, {
    store,
    sender,
    webConfig: options.webConfig ?? (() => readWebConfig()),
    log: warn,
  });
  registerAdminRoutes(app, options.adminGuard ?? requireAdmin, { store });

  return app;
}
