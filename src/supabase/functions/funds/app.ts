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
 * Four routes are registered above the session guard: the health probe; the
 * two job routes (the monthly refresh and the link check), called by pg_cron
 * with the cron token and no session, whose own `cronGuard` (by default `requireCronAuth`) refuses
 * everything else; and `GET /funds/website`, the public "Our Funds" page's
 * list, which returns only what that page shows. Every other route passes
 * `guard` first: by default the main function's
 * `requireAuth`, which also applies the account-state checks. Writes then pass
 * `adminGuard` (by default `requireAdmin`), and approving new figures or
 * choosing what is on the website, or importing a platform's list, passes
 * `ownerGuard` (by default `requireSuperAdmin`). `supabase/config.toml` leaves the
 * gateway's own JWT check off for this function, as for the others, so these
 * guards are the boundary. A new route goes below the `app.use` that installs
 * the guard, never above.
 *
 * See docs/architecture/fund-library.md.
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import { aiUsageLimit } from '../server/ai-usage-limit.ts';
import { requireAdmin, requireAuth, requireSuperAdmin } from '../server/auth-mw.ts';
import { requireCronAuth } from '../server/cron-auth.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import { createModuleLogger } from '../server/stderr-logger.ts';
import { registerDraftRoutes } from './draft-routes.ts';
import { createSupabaseDraftStore, type DraftStore } from './draft-store.ts';
import { readFactSheet, type ReadSheet } from './fact-sheet-reader.ts';
import { registerRefreshJob, type RefreshDeps } from './fact-sheet-refresh.ts';
import { registerFactSheetRoutes } from './fact-sheet-routes.ts';
import { createSupabaseFundStore, serviceClient, type FundStore } from './fund-store.ts';
import { createLinkSite, registerLinkRefreshJob, type LinkSite } from './link-refresh.ts';
import { registerLibraryRoutes } from './library-routes.ts';
import { registerPlatformRoutes } from './platform-routes.ts';
import { createSupabasePlatformStore, type PlatformStore } from './platform-store.ts';
import { registerPublicFunds, registerWebsiteRoutes } from './website-routes.ts';

/** Reported by the health probe. */
export const FUNDS_VERSION = '1.0.0';

/** Supabase routes every request to this function under its name. */
export const FUNDS_PREFIX = '/funds';

/** One fund is well under a kilobyte; pasted figures for a whole library are the largest body. */
export const FUNDS_BODY_LIMIT_BYTES = 128 * 1024;

export interface FundsAppOptions {
  /** Who may use the function at all. Defaults to any signed-in user. */
  guard?: MiddlewareHandler;
  /** Who may change the library, after `guard`. Defaults to admins. */
  adminGuard?: MiddlewareHandler;
  /** Who may approve new figures, after `guard`. Defaults to super admins. */
  ownerGuard?: MiddlewareHandler;
  store?: () => FundStore;
  drafts?: () => DraftStore;
  platforms?: () => PlatformStore;
  /** Reads a fact sheet. Defaults to fetching it and asking the model. */
  readFactSheet?: ReadSheet;
  /** Meters fact sheet reads. Defaults to the server's AI usage limits. */
  aiLimit?: MiddlewareHandler;
  /** The web, as the link check sees it. Defaults to the real one. */
  linkSite?: LinkSite;
  /** Who may run the scheduled jobs. Defaults to the scheduled jobs' cron token. */
  cronGuard?: MiddlewareHandler;
  /** The refresh's clock. Defaults to the real one. */
  now?: () => Date;
}

function defaultStore(): () => FundStore {
  let store: FundStore | null = null;
  return () => (store ??= createSupabaseFundStore());
}

function defaultDrafts(): () => DraftStore {
  let drafts: DraftStore | null = null;
  return () => (drafts ??= createSupabaseDraftStore(serviceClient));
}

function defaultPlatforms(): () => PlatformStore {
  let platforms: PlatformStore | null = null;
  return () => (platforms ??= createSupabasePlatformStore(serviceClient));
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

  const store = options.store ?? defaultStore();
  const drafts = options.drafts ?? defaultDrafts();
  const read: ReadSheet =
    options.readFactSheet ?? ((url, wanted, seenHash) => readFactSheet(url, wanted, seenHash));
  const log = createModuleLogger('funds');
  const warn: RefreshDeps['warn'] = (message, detail) => log.warn(message, detail);

  // Above the session guard. Postgres calls the jobs, with the cron token and
  // no session; their own guard refuses everything else.
  const cronGuard = options.cronGuard ?? requireCronAuth;
  const warn = (message: string, detail?: Record<string, unknown>) => log.warn(message, detail);
  registerRefreshJob(app, cronGuard, { store, drafts, read, now: options.now, warn });
  registerLinkRefreshJob(app, cronGuard, {
    store,
    site: options.linkSite ?? createLinkSite(),
    now: options.now,
    warn,
  });

  // Also above it: the website reads this without signing in.
  registerPublicFunds(app, { store });

  // Everything registered from here on is behind the session guard.
  app.use(`${FUNDS_PREFIX}/*`, options.guard ?? requireAuth);
  const adminGuard = options.adminGuard ?? requireAdmin;
  const ownerGuard = options.ownerGuard ?? requireSuperAdmin;
  registerLibraryRoutes(app, { admin: adminGuard, owner: ownerGuard }, { store });
  registerWebsiteRoutes(app, ownerGuard, { store });
  registerPlatformRoutes(
    app,
    { admin: adminGuard, owner: ownerGuard },
    { store, platforms: options.platforms ?? defaultPlatforms(), now: options.now },
  );
  registerFactSheetRoutes(app, adminGuard, {
    store,
    read,
    aiLimit: options.aiLimit ?? aiUsageLimit({ surface: 'fund-fact-sheet' }),
  });

  registerDraftRoutes(
    app,
    { admin: adminGuard, owner: ownerGuard },
    { store, drafts, now: options.now, warn },
  );

  return app;
}
