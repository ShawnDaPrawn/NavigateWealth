/**
 * Work that must finish after the response has gone out.
 *
 * The Supabase edge runtime may suspend an isolate as soon as its response is
 * returned, so an un-awaited promise can stop at its first await.
 * `EdgeRuntime.waitUntil` keeps it alive. Where that hook does not exist
 * (Vitest, a plain Deno process) the promise returned is the work itself.
 *
 * `work` must handle its own errors. Await what this returns.
 */
export function keepAlive(work: Promise<void>): Promise<void> {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } })
    .EdgeRuntime;
  if (typeof runtime?.waitUntil !== 'function') return work;
  runtime.waitUntil(work);
  return Promise.resolve();
}
