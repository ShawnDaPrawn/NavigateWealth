/**
 * The will builder's Hono app: the shared function shell
 * (`../server/function-shell.ts`), then the guard, then the routes.
 *
 * `createWillsApp()` starts no server, so a test can build as many as it
 * needs. `index.ts` is the console override and the serve call, nothing else.
 *
 * WHO MAY CALL IT
 * ---------------
 * Three routes answer without a session: the health probe, the check of an
 * issued will's code or file (`verify-route.ts`), which is for whoever holds
 * the document and is limited per caller, and the status (`setting-route.ts`),
 * which says only whether the builder is on for clients. A fourth answers the
 * nightly job alone: the removal of files no will points to (`file-sweep.ts`),
 * which needs the shared cron token instead of a session.
 *
 * Every other route passes two checks first. `guard` is the main function's
 * sign-in check: it refuses a caller with no session and says who the rest
 * are. The gate (`client-gate.ts`) then lets an admin through, and a client
 * only while the will builder is switched on for clients (`setting.ts`). It
 * ships switched off (docs/ROADMAP.md §9d), so until the owner switches it
 * on a client is refused on every route here. A route that is for admins
 * whatever the setting says puts `adminOnly` in front of its own handler.
 *
 * `supabase/config.toml` leaves the gateway's own JWT check off for this
 * function, as it does for the main one, so these checks are the boundary.
 * A new route goes below the `app.use` lines that install them, never above.
 */
import type { Context, Hono, MiddlewareHandler } from 'npm:hono';

import type { AuditLogInput } from '../server/admin-audit-service.ts';
import { requireAuth } from '../server/auth-mw.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import { registerAnswersRoutes } from './answers-route.ts';
import { registerAssessRoute } from './assess-route.ts';
import { registerDraftingCheckRoute } from './check-route.ts';
import { createAskClaude, type AskFor } from './claude.ts';
import { clientGate } from './client-gate.ts';
import { registerDraftsRoutes, type DraftAllowance } from './drafts-route.ts';
import { registerSweepRoute, type UnclaimedFiles } from './file-sweep.ts';
import { createTellAdviser, type TellAdviser } from './held-alert.ts';
import { registerIssueRoutes } from './issue-route.ts';
import { registerReviewRoute } from './review-route.ts';
import { registerWillPdfRoutes } from './will-pdf-route.ts';
import { southAfricanDate } from './sa-date.ts';
import { createSupabaseSavedAnswers, type SavedAnswersStore } from './saved-answers.ts';
import { registerSettingRoutes, registerStatusRoute } from './setting-route.ts';
import { createKvWillBuilderSetting, type WillBuilderSettingStore } from './setting.ts';
import { createSupabaseWillStore, type WillStore } from './store.ts';
import { registerVerifyRoute, type VerifyAllowance } from './verify-route.ts';
import { createSupabaseWillFiles, type WillFiles } from './will-files.ts';

/** Reported by the health probe. */
export const WILLS_VERSION = '1.13.0';

/** Supabase routes every request to this function under its name. */
export const WILLS_PREFIX = '/wills';

/**
 * The largest body a route here accepts. A full set of answers is a few
 * kilobytes; this leaves room for a long list of people and gifts and refuses
 * anything that is plainly not a questionnaire.
 */
export const WILLS_BODY_LIMIT_BYTES = 256 * 1024;

export interface WillsAppOptions {
  /**
   * The sign-in check: refuses a caller with no session and says who the rest
   * are. A test passes one that names its caller.
   */
  guard?: MiddlewareHandler;
  /** Whether clients may use the builder. A test passes one held in memory. */
  setting?: WillBuilderSettingStore;
  /** Today's date in South Africa, as YYYY-MM-DD. A test passes a fixed day. */
  today?: () => string;
  /** How a request reaches Claude. A test passes a stand-in; nothing else does. */
  askFor?: AskFor;
  /** Where wills are kept. A test passes one held in memory. */
  store?: WillStore;
  /** Where unfinished answers are kept. A test passes one held in memory. */
  saved?: SavedAnswersStore;
  /** Where issued wills' files are kept. A test passes one held in memory. */
  files?: WillFiles;
  /** The audit trail. A test collects what is written to it. */
  record?: (entry: AuditLogInput) => unknown;
  /** Counts a public check of a will against its caller. A test passes its own. */
  allowVerify?: (caller: string) => Promise<VerifyAllowance>;
  /** Counts a client's request for a draft. A test passes its own. */
  allowDraft?: (caller: string) => Promise<DraftAllowance>;
  /** Keeps work alive after its response has been sent. A test collects it. */
  afterResponse?: (work: Promise<void>) => void;
  /** The time in milliseconds. A test moves it. */
  now?: () => number;
  /** Tells the client's adviser a will is held. A test passes a stand-in. */
  tellAdviser?: TellAdviser;
  /** The files no will points to. A test passes its own. */
  unclaimed?: UnclaimedFiles;
  /** Whether a request holds the cron token. A test passes its own. */
  allowCron?: (c: Context) => Promise<boolean>;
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
  const guard = options.guard ?? requireAuth;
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
  const setting = options.setting ?? createKvWillBuilderSetting();
  const files = options.files ?? createSupabaseWillFiles();

  // Public on purpose, so they are registered above the guard: the check of
  // an issued will's code or file, and whether the builder is on for clients.
  registerVerifyRoute(app, { store, allow: options.allowVerify, now: options.now });
  registerStatusRoute(app, setting);
  // The nightly removal of files no will points to: the cron token, no session.
  registerSweepRoute(app, { files, unclaimed: options.unclaimed, allow: options.allowCron });

  // Everything registered from here on is behind the sign-in check and the
  // gate, in that order.
  app.use('/wills/*', guard);
  app.use('/wills/*', clientGate(setting));
  registerSettingRoutes(app, { setting, record: options.record, now: options.now });
  registerAnswersRoutes(app, options.saved ?? createSupabaseSavedAnswers());
  registerAssessRoute(app, today);
  registerDraftingCheckRoute(app, askFor);
  registerDraftsRoutes(app, {
    store,
    today,
    askFor,
    afterResponse: options.afterResponse ?? keepAliveAfterResponse,
    engineVersion: WILLS_VERSION,
    allowDraft: options.allowDraft,
    now: options.now,
    tellAdviser: options.tellAdviser ?? createTellAdviser(),
  });
  registerWillPdfRoutes(app, { store, now: options.now });
  registerReviewRoute(app, { store });
  registerIssueRoutes(app, {
    store,
    files,
    now: options.now,
    record: options.record,
  });

  return app;
}
