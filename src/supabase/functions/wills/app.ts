/**
 * The will builder's Hono app: the shared function shell
 * (`../server/function-shell.ts`), then the guard, then the routes.
 *
 * `createWillsApp()` starts no server, so a test can build as many as it
 * needs. `index.ts` is the console override and the serve call, nothing else.
 *
 * WHO MAY CALL IT
 * ---------------
 * Two routes answer without a session: the health probe, and the check of an
 * issued will's code or file (`verify-route.ts`), which is for whoever holds
 * the document and is limited per caller. Every other route passes `guard`
 * first. The default guard is the main function's admin check, because the
 * will builder ships switched off (docs/ROADMAP.md §9d): until the portal
 * questionnaire lands behind its admin setting, a client has no route here
 * at all. `supabase/config.toml` leaves the gateway's own JWT check off for
 * this function, as it does for the main one, so this guard is the boundary.
 * A new route goes below the `app.use` that installs it, never above.
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import type { AuditLogInput } from '../server/admin-audit-service.ts';
import { requireAdmin } from '../server/auth-mw.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import { registerAssessRoute } from './assess-route.ts';
import { registerDraftingCheckRoute } from './check-route.ts';
import { createAskClaude, type AskFor } from './claude.ts';
import { registerDraftsRoutes } from './drafts-route.ts';
import { registerIssueRoutes } from './issue-route.ts';
import { registerWillPdfRoutes } from './will-pdf-route.ts';
import { southAfricanDate } from './sa-date.ts';
import { createSupabaseWillStore, type WillStore } from './store.ts';
import { registerVerifyRoute, type VerifyAllowance } from './verify-route.ts';
import { createSupabaseWillFiles, type WillFiles } from './will-files.ts';

/** Reported by the health probe. */
export const WILLS_VERSION = '1.8.0';

/** Supabase routes every request to this function under its name. */
export const WILLS_PREFIX = '/wills';

/**
 * The largest body a route here accepts. A full set of answers is a few
 * kilobytes; this leaves room for a long list of people and gifts and refuses
 * anything that is plainly not a questionnaire.
 */
export const WILLS_BODY_LIMIT_BYTES = 256 * 1024;

export interface WillsAppOptions {
  /** Who may use every route but the health probe. Defaults to admins. */
  guard?: MiddlewareHandler;
  /** Today's date in South Africa, as YYYY-MM-DD. A test passes a fixed day. */
  today?: () => string;
  /** How a request reaches Claude. A test passes a stand-in; nothing else does. */
  askFor?: AskFor;
  /** Where wills are kept. A test passes one held in memory. */
  store?: WillStore;
  /** Where issued wills' files are kept. A test passes one held in memory. */
  files?: WillFiles;
  /** The audit trail. A test collects what is written to it. */
  record?: (entry: AuditLogInput) => unknown;
  /** Counts a public check of a will against its caller. A test passes its own. */
  allowVerify?: (caller: string) => Promise<VerifyAllowance>;
  /** Keeps work alive after its response has been sent. A test collects it. */
  afterResponse?: (work: Promise<void>) => void;
  /** The time in milliseconds. A test moves it. */
  now?: () => number;
}

/**
 * Supabase's runtime keeps a worker alive for a promise handed to
 * `EdgeRuntime.waitUntil`. Anywhere else the work simply runs on.
 */
function keepAliveAfterResponse(work: Promise<void>): void {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (work: Promise<unknown>) => void } })
    .EdgeRuntime;
  if (typeof runtime?.waitUntil === 'function') runtime.waitUntil(work);
}

export function createWillsApp(options: WillsAppOptions = {}): Hono {
  const guard = options.guard ?? requireAdmin;
  const today = options.today ?? (() => southAfricanDate());
  const askFor = options.askFor ?? ((finishBy) => createAskClaude({ finishBy }));

  // CORS, the body ceiling, the request id, the error handler, the 404 and
  // the health probe: the same shell every small function is built in.
  const app = createFunctionShell({
    service: 'wills',
    prefix: WILLS_PREFIX,
    version: WILLS_VERSION,
    bodyLimitBytes: WILLS_BODY_LIMIT_BYTES,
    allowMethods: ['GET', 'POST'],
    logTag: '[WILLS]',
  });

  const store = options.store ?? createSupabaseWillStore();

  // Public on purpose, so it is registered above the guard: the check of an
  // issued will's code or file.
  registerVerifyRoute(app, { store, allow: options.allowVerify, now: options.now });

  // Everything registered from here on is behind the guard.
  app.use('/wills/*', guard);
  registerAssessRoute(app, today);
  registerDraftingCheckRoute(app, askFor);
  registerDraftsRoutes(app, {
    store,
    today,
    askFor,
    afterResponse: options.afterResponse ?? keepAliveAfterResponse,
    engineVersion: WILLS_VERSION,
    now: options.now,
  });
  registerWillPdfRoutes(app, { store, now: options.now });
  registerIssueRoutes(app, {
    store,
    files: options.files ?? createSupabaseWillFiles(),
    now: options.now,
    record: options.record,
  });

  return app;
}
