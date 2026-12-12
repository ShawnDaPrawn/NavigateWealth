/**
 * Request-scoped context (Stage B / B4)
 * =====================================
 *
 * WHAT THIS SOLVES
 * ----------------
 * ~235 module-scoped loggers (`createModuleLogger('x')`) write lines with no
 * correlation id, so when something fails you cannot tell which request's log
 * lines belong together — on a backend that serves concurrent requests in one
 * isolate. Threading the Hono `Context` through every one of those call sites
 * is a mechanical change across hundreds of files; this reaches all of them at
 * once by putting the id in ambient async state that the logger reads.
 *
 * WHY AsyncLocalStorage AND NOT A MODULE-LEVEL VARIABLE
 * ----------------------------------------------------
 * A module-level `currentRequestId` would be shared by every request the
 * isolate is serving concurrently, so request A's log lines would be stamped
 * with request B's id. That is worse than no id at all: it produces confident,
 * wrong correlation. AsyncLocalStorage keeps a distinct store per async call
 * chain, which is exactly the shape of the problem.
 *
 * Verified under Deno 2.8.1 (the version CI pins): five concurrent `run()`
 * chains each observed only their own store across `await` boundaries, and
 * `getStore()` outside a `run()` returned `undefined`.
 *
 * WHY IT IS FEATURE-DETECTED
 * --------------------------
 * The DEPLOYED target is Supabase's edge runtime, a Deno fork — not stock Deno,
 * and not something this repo can execute. Rather than assert that
 * `node:async_hooks` is present there, this module imports it lazily and falls
 * back to a no-op if it is missing: logs then simply carry no request id, which
 * is today's behaviour. A correlation-id feature must never be able to take
 * down the request path it decorates.
 */

export interface RequestContext {
  requestId: string;
  /**
   * The request's method and path (`POST /make-server-91ed8379/client-birthdays/send-greetings`).
   * Recorded against every email sent during the request (email-delivery-log.ts),
   * so a send can be traced back to the route or scheduled job that made it.
   */
  route?: string;
  /**
   * The exception the shared error handler turned into a 500, handed to the
   * root 5xx observer in create-app.ts so it can be recorded ONCE, with the
   * full request path. Sub-routers see a stripped path (`/documents/1` rather
   * than `/policies/documents/1`), so recording at the root labels it right.
   */
  capturedError?: Error;
  /**
   * Who the request was verified as, set by the auth guards in auth-mw.ts once
   * the token has been checked with GoTrue and the role resolved from trusted
   * sources. The audit trail attributes an entry to this person rather than to
   * whatever a call site passed, because call sites have passed `'system'`, a
   * hard-coded `'admin'` and an id read from the request body.
   */
  actor?: RequestActor;
  /**
   * True once an audit entry has been written during the request. The request
   * recorder (`recordStaffRequest` in admin-audit-service.ts) writes its own
   * entry only when no handler wrote a more specific one.
   */
  audited?: boolean;
  /**
   * True when every audit entry of the request must stay off the audit trail
   * screen and out of its export. Set by a router with `noteRestrictedRequest`
   * before anything else runs.
   */
  restricted?: boolean;
}

/** The verified principal of a request. `email` is only a fallback for a name. */
export interface RequestActor {
  id: string;
  role: string;
  email?: string;
}

/**
 * Marks a 5xx response the error handler already recorded itself (only when
 * no request context exists, e.g. a sub-router exercised directly). The root
 * observer skips such responses and strips the header before it leaves.
 */
export const ISSUE_RECORDED_HEADER = 'x-nw-issue-recorded';

/** The subset of AsyncLocalStorage this module uses. */
interface AsyncStore {
  run<T>(store: RequestContext, fn: () => T): T;
  getStore(): RequestContext | undefined;
}

/**
 * Resolved AsyncLocalStorage instance, or null once we know it is unavailable.
 *
 * Module-level on purpose, and safe: the INSTANCE is shared, the STORE it hands
 * out is per-async-context. Sharing the instance is how AsyncLocalStorage is
 * meant to be used; sharing the request id would be the bug described above.
 */
let store: AsyncStore | null = null;
let initialisation: Promise<void> | null = null;

async function ensureInitialised(): Promise<void> {
  if (store !== null || initialisation !== null) {
    await initialisation;
    return;
  }
  initialisation = (async () => {
    try {
      const mod = await import('node:async_hooks');
      store = new mod.AsyncLocalStorage() as unknown as AsyncStore;
    } catch (err: unknown) {
      // Degrade, loudly enough that an operator can find it, once per isolate.
      console.error(
        '[REQUEST-CONTEXT] node:async_hooks unavailable — log lines will carry no ' +
          'request id. This is a degradation, not a failure:',
        err instanceof Error ? err.message : err,
      );
      store = null;
    }
  })();
  await initialisation;
}

/**
 * Run `fn` with `context` visible to `getRequestContext()` for the whole async
 * chain beneath it — including sub-routers dispatched via `router.fetch()`,
 * which run inside this same chain.
 */
export async function runWithRequestContext<T>(
  context: RequestContext,
  fn: () => Promise<T>,
): Promise<T> {
  await ensureInitialised();
  if (!store) return fn();
  return store.run(context, fn);
}

/**
 * The current request's context, or undefined outside a request.
 *
 * Synchronous by necessity — the logger's formatting path is synchronous, and
 * making it async would change every log call site, which is the cost this
 * module exists to avoid. Safe because any log emitted during a request happens
 * after `runWithRequestContext` has already awaited initialisation.
 */
export function getRequestContext(): RequestContext | undefined {
  return store?.getStore();
}

/**
 * Note who this request was verified as. A no-op outside a request context
 * (a sub-router exercised directly in a test, or a runtime without
 * AsyncLocalStorage), which only costs the audit trail its attribution check.
 */
export function noteRequestActor(actor: RequestActor): void {
  const context = store?.getStore();
  if (context) context.actor = actor;
}

/** Mark the request so that every audit entry written during it is restricted. */
export function noteRestrictedRequest(): void {
  const context = store?.getStore();
  if (context) context.restricted = true;
}

/** Test seam: forget the resolved instance so a test can exercise both paths. */
export function __resetRequestContextForTests(): void {
  store = null;
  initialisation = null;
}
