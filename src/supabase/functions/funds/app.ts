/**
 * The `funds` function's Hono app: the shared function shell
 * (`../server/function-shell.ts`), then the guard, then the routes.
 *
 * WHY A FUNCTION OF ITS OWN
 * -------------------------
 * The main function is at its deploy size limit (docs/STATUS.md, "Standing
 * constraints"), so the fund library lives here, the way the will builder
 * lives in `wills` and push in `notifications`. Nothing under `../server` may
 * import this folder (`funds-function-graph.test.ts`). This folder may import
 * from `../server`: it uses the same sign-in checks and CORS list, so the
 * functions cannot disagree about who a caller is.
 *
 * WHO MAY CALL IT
 * ---------------
 * The health probe is the only route that answers without a session. Every
 * other route passes `guard` first: by default the main function's
 * `requireAuth`, which also applies the account-state checks. Writes then pass
 * `adminGuard` (by default `requireAdmin`). `supabase/config.toml` leaves the
 * gateway's own JWT check off for this function, as for the others, so these
 * guards are the boundary. A new route goes below the `app.use` that installs
 * the guard, never above.
 *
 * See docs/architecture/fund-library.md.
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import { aiUsageLimit } from '../server/ai-usage-limit.ts';
import { requireAdmin, requireAuth } from '../server/auth-mw.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import { readFactSheet, type FactSheetRead } from './fact-sheet-reader.ts';
import { registerFactSheetRoutes } from './fact-sheet-routes.ts';
import { createSupabaseFundStore, type FundStore } from './fund-store.ts';
import { registerLibraryRoutes } from './library-routes.ts';

/** Reported by the health probe. */
export const FUNDS_VERSION = '1.0.0';

/** Supabase routes every request to this function under its name. */
export const FUNDS_PREFIX = '/funds';

/** One fund is well under a kilobyte. */
export const FUNDS_BODY_LIMIT_BYTES = 16 * 1024;

export interface FundsAppOptions {
  /** Who may use the function at all. Defaults to any signed-in user. */
  guard?: MiddlewareHandler;
  /** Who may change the library, after `guard`. Defaults to admins. */
  adminGuard?: MiddlewareHandler;
  store?: () => FundStore;
  /** Reads a fact sheet. Defaults to fetching it and asking the model. */
  readFactSheet?: (url: string) => Promise<FactSheetRead>;
  /** Meters fact sheet reads. Defaults to the server's AI usage limits. */
  aiLimit?: MiddlewareHandler;
}

function defaultStore(): () => FundStore {
  let store: FundStore | null = null;
  return () => (store ??= createSupabaseFundStore());
}

export function createFundsApp(options: FundsAppOptions = {}): Hono {
  const app = createFunctionShell({
    service: 'funds',
    prefix: FUNDS_PREFIX,
    version: FUNDS_VERSION,
    bodyLimitBytes: FUNDS_BODY_LIMIT_BYTES,
    allowMethods: ['GET', 'POST', 'PUT'],
    logTag: '[FUNDS]',
  });

  // Everything registered from here on is behind the session guard.
  app.use(`${FUNDS_PREFIX}/*`, options.guard ?? requireAuth);
  const store = options.store ?? defaultStore();
  const adminGuard = options.adminGuard ?? requireAdmin;
  registerLibraryRoutes(app, adminGuard, { store });
  registerFactSheetRoutes(app, adminGuard, {
    store,
    read: options.readFactSheet ?? ((url) => readFactSheet(url)),
    aiLimit: options.aiLimit ?? aiUsageLimit({ surface: 'fund-fact-sheet' }),
  });

  return app;
}
