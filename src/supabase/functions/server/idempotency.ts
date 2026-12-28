/**
 * Idempotency Middleware (Phase 0.2)
 *
 * Implements RFC-style `Idempotency-Key` header support for mutating
 * endpoints. The first request with a given key executes normally; the
 * cached response is replayed for any subsequent request with the SAME key
 * for `IDEMPOTENCY_TTL_MS` (24h by default).
 *
 * Why this matters for e-signatures specifically:
 *   • Network retries after a 502 must not create duplicate envelopes.
 *   • Double-clicked "Send" buttons must not double-charge or double-mail.
 *   • Mobile clients on flaky connections frequently retry POSTs.
 *
 * Storage: KV-backed for now (cluster-wide via Supabase). Migration to
 * Postgres is straightforward once the dual-write window in Phase 0.1
 * lands — the interface stays identical.
 *
 * Scope: ANY route can opt-in via the `requireIdempotency()` middleware
 * factory below. Idempotency is OPTIONAL on a per-request basis — the
 * client must send the header. This matches Stripe / GitHub semantics:
 *   • No header → behave as before (legacy callers keep working).
 *   • Header sent → guaranteed at-most-once over the TTL.
 *
 * Conflict semantics (per Stripe's spec):
 *   • Same key + same body → replay original response.
 *   • Same key + DIFFERENT body → 409 (a misuse signal to the caller).
 *   • Same key + in-flight first request → 409 with retry-after hint
 *     (rather than fan-out, which is hard to reason about).
 *   • Same key after a refusal (4xx or 5xx) → the request runs again.
 *   • Same key from another person → a request of its own.
 *
 * @module server/idempotency
 */

import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import type { MiddlewareHandler } from 'npm:hono';
import type { ContentfulStatusCode } from 'npm:hono/utils/http-status';
import { sha256Hex } from './sha256.ts';

const log = createModuleLogger('idempotency');

const IDEMPOTENCY_PREFIX = 'idempotency:';
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const IN_FLIGHT_TTL_MS = 60 * 1000; // 60s safety net for crashed handlers

/** Maximum stored response body size in bytes (256 KB).
 *  Larger responses bypass the cache and execute every retry — safer than
 *  filling KV with massive payloads. */
const MAX_CACHED_BODY_BYTES = 256 * 1024;

/** Loose key shape — UUIDs, ULIDs, opaque tokens are all fine.
 *  Reject anything obviously malicious (CRLF injection / path traversal). */
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

interface CachedRecord {
  /** Stable hash of the request body — used for "same key, different body" detection. */
  bodyHash: string;
  /** HTTP status to replay. */
  status: number;
  /** Response body to replay (string; may be JSON). */
  body: string;
  /** Recorded `content-type` so the replay matches exactly. */
  contentType: string;
  /** When the original request finished. */
  completedAt: number;
  /** When the cached entry expires. */
  expiresAt: number;
}

interface InFlightMarker {
  startedAt: number;
  expiresAt: number;
}

/** Compose the storage key. We bind the path so two endpoints can't
 *  collide on the same key (e.g. someone using "abc" for both /send and
 *  /void), and the signed-in person so nobody is handed an answer that was
 *  written for somebody else. A signer has no user id: the token in their
 *  body is part of the hash that has to match. */
function recordKey(owner: string | undefined, path: string, key: string): string {
  return `${IDEMPOTENCY_PREFIX}${owner ?? 'public'}:${path}:${key}`;
}

/**
 * Hono middleware: enforce idempotency when an `Idempotency-Key` is sent.
 *
 * Usage, always after the sign-in check, which says whose request it is:
 *   esignRoutes.post('/envelopes', requireAdmin, requireIdempotency(), async (c) => { ... })
 *
 * If you want to ALWAYS require the header (e.g. on /send), pass
 * `{ required: true }`.
 */
export function requireIdempotency(opts?: { required?: boolean }): MiddlewareHandler {
  const required = opts?.required ?? false;

  return async (c, next) => {
    const key = c.req.header('Idempotency-Key') ?? c.req.header('idempotency-key');

    if (!key) {
      if (required) {
        return c.json({ error: 'Idempotency-Key header is required for this endpoint' }, 400);
      }
      return next();
    }

    if (!KEY_PATTERN.test(key)) {
      return c.json({ error: 'Idempotency-Key must be 8-128 chars, [A-Za-z0-9_-] only' }, 400);
    }

    const path = new URL(c.req.url).pathname;
    const storeKey = recordKey(c.get('userId'), path, key);

    // Capture the raw body once so we can:
    //   1. Hash it for body-mismatch detection.
    //   2. Replay it back into the handler (Hono only lets you read once).
    // As bytes: an uploaded PDF read as text has every byte that is not valid
    // UTF-8 replaced, and the handler then stores a file that does not open.
    const rawBody = await c.req.arrayBuffer();
    const bodyHash = await sha256Hex(rawBody);

    // Re-attach the body for downstream handlers — Hono doesn't expose a
    // public way to do this, so we wrap the underlying Request.
    const originalReq = c.req.raw;
    const replay = new Request(originalReq.url, {
      method: originalReq.method,
      headers: originalReq.headers,
      body: rawBody.byteLength === 0 ? null : rawBody,
    });
    // Hono's `req.raw` is read-only in the type defs but mutable at runtime;
    // this is the documented escape hatch for body re-reads. We cast through
    // `unknown` so the assignment compiles whether or not the npm:hono types
    // resolve in the host TS project (Deno tsc resolves them, Node tsc does
    // not — both must build).
    (c.req as unknown as { raw: Request }).raw = replay;

    // ── Existing record? ──
    const cached = (await kv.get(storeKey)) as CachedRecord | InFlightMarker | null;

    const now = Date.now();
    const inProgress = () => {
      c.header('Retry-After', '5');
      return c.json(
        {
          error: 'A request with this Idempotency-Key is still in progress',
          code: 'idempotency_in_progress',
        },
        409,
      );
    };

    if (cached && cached.expiresAt > now) {
      // In-flight marker (no body field)
      if (!('body' in cached)) return inProgress();
      if (cached.bodyHash !== bodyHash) {
        log.warn('Idempotency-Key body mismatch', {
          path,
          keyHashPrefix: bodyHash.slice(0, 8),
        });
        return c.json(
          {
            error: 'Idempotency-Key was reused with a different request body',
            code: 'idempotency_body_mismatch',
          },
          409,
        );
      }
      // Replay the original response verbatim.
      c.header('Idempotency-Replayed', 'true');
      c.header('Content-Type', cached.contentType);
      return c.body(cached.body, cached.status as ContentfulStatusCode);
    }

    // Claim the key, in one step: of two requests that arrive together, only
    // one gets to do the work. An expired record is out of the way first, and
    // only that one: the other request may have claimed the key by now.
    if (cached) await kv.delIfFieldEquals(storeKey, 'expiresAt', String(cached.expiresAt));
    const claim: InFlightMarker = { startedAt: now, expiresAt: now + IN_FLIGHT_TTL_MS };
    if (!(await kv.setIfAbsent(storeKey, claim))) return inProgress();

    await next();

    // The work is done by now. A record that cannot be written must not turn it
    // into an error, or the caller does it all again.
    const settle = async (record: CachedRecord | null) => {
      try {
        if (record) await kv.set(storeKey, record);
        else await kv.del(storeKey);
      } catch (error) {
        log.error('Could not store the answer for a repeated request', error, { path });
      }
    };

    // ── Persist the response ──
    // Hono's `c.res` is the canonical response object the framework will
    // send. Read once, store, then re-attach a fresh Response (since we
    // consumed the body).
    const res = c.res;
    if (!res) return;

    const contentType = res.headers.get('content-type') ?? 'application/json';
    let body: string;
    try {
      body = await res.clone().text();
    } catch (err) {
      log.warn('Failed to capture idempotent response body', { err });
      // Drop the in-flight marker so the next retry can proceed.
      return settle(null);
    }

    if (body.length > MAX_CACHED_BODY_BYTES) {
      log.info('Idempotent response too large — not caching', { path, sizeBytes: body.length });
      return settle(null);
    }

    // Only an answer that did the work is remembered. A refusal did none, and
    // its cause can be gone in a minute: a missing permission, a document that
    // somebody else had open, a fault of ours. Remembering it would refuse the
    // same request for a day.
    if (res.status >= 400) {
      return settle(null);
    }

    const completedAt = Date.now();
    await settle({
      bodyHash,
      status: res.status,
      body,
      contentType,
      completedAt,
      expiresAt: completedAt + IDEMPOTENCY_TTL_MS,
    });
  };
}
