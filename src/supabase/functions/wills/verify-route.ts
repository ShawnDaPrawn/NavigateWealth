/**
 * POST /wills/verify: was this will issued here?
 *
 * Besides the health probe this is the one route that answers without a
 * session. A person who holds an issued will holds its code, printed on every
 * page, and may hold its file. They send one or the other:
 *
 *   { "code": "NW-7K3M-Q9TD-X2HP" }   the code, however it was typed
 *   { "hash": "<64 hex characters>" }  the file's SHA-256, worked out in the
 *                                      person's own browser
 *
 * The file itself is never sent. The answer says whose will it is, when it
 * was issued and how many pages it has: what is needed to compare with the
 * document in hand, and nothing that document does not already say. A file
 * that matches is the stored file, byte for byte. A code that matches says
 * only that such a will was issued; it cannot say that the pages in hand are
 * unchanged, and the answer's `matchedBy` tells the page which it was.
 *
 * A code that names no will and a file that matches none get the same plain
 * `verified: false`. The route is public, so each caller's address is
 * limited: every check that is looked up counts, and a caller over the limit
 * gets 429 and when to try again. A request that cannot be a check is refused
 * before it is counted or looked up, so it costs the database nothing.
 */
import type { Context, Hono } from 'npm:hono';

import { extractClientIp } from '../../../shared/submissions/blockedIpAddresses.ts';
import { readVerificationCode } from '../../../shared/wills/verificationCode.ts';
import { checkRateLimit, type RateLimitConfig } from '../server/rateLimiter.ts';
import { retryAfterSeconds } from '../server/retry-after.ts';
import type { WillStore } from './store.ts';

/**
 * Enough for a person checking a handful of documents, and far too few to
 * find a code by trying them: there are 32 to the power of 12.
 */
export const VERIFY_LIMIT: RateLimitConfig = {
  maxAttempts: 30,
  windowMs: 10 * 60 * 1000,
  blockDurationMs: 15 * 60 * 1000,
};

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** Whether a caller may ask again, and if not, when. */
export interface VerifyAllowance {
  allowed: boolean;
  resetAt: Date;
}

export interface VerifyRouteOptions {
  store: WillStore;
  /** Counts a request against its caller. A test passes its own. */
  allow?: (caller: string) => Promise<VerifyAllowance>;
  /** The time in milliseconds. A test moves it. */
  now?: () => number;
}

const refuse = (c: Context, code: string, error: string) => c.json({ error, code }, 400);

export function registerVerifyRoute(app: Hono, options: VerifyRouteOptions): void {
  const { store } = options;
  const allow =
    options.allow ?? ((caller: string) => checkRateLimit(caller, 'WILL_VERIFY', VERIFY_LIMIT));
  const now = options.now ?? (() => Date.now());

  app.post('/wills/verify', async (c) => {
    c.header('Cache-Control', 'no-store');

    const body = (await c.req.json().catch(() => null)) as {
      code?: unknown;
      hash?: unknown;
    } | null;
    const typedCode = typeof body?.code === 'string' ? body.code : null;
    const typedHash = typeof body?.hash === 'string' ? body.hash : null;
    if ((typedCode === null) === (typedHash === null)) {
      return refuse(c, 'VERIFY_WHAT', 'Send the code on the will, or the SHA-256 of its file.');
    }

    let by: { code: string } | { sha256: string };
    if (typedCode !== null) {
      const code = readVerificationCode(typedCode);
      if (!code) return refuse(c, 'CODE_MALFORMED', 'That is not a verification code.');
      by = { code };
    } else {
      const sha256 = (typedHash as string).trim().toLowerCase();
      if (!SHA256_HEX.test(sha256)) {
        return refuse(c, 'HASH_MALFORMED', 'That is not a SHA-256 fingerprint.');
      }
      by = { sha256 };
    }

    // Cloudflare's own header first: the first X-Forwarded-For entry is
    // whatever the caller sent.
    const address = extractClientIp((name) => c.req.header(name)) ?? 'unknown';
    const allowance = await allow(`ip:${address}`);
    if (!allowance.allowed) {
      const wait = retryAfterSeconds(allowance.resetAt, now());
      c.header('Retry-After', String(wait));
      return c.json(
        {
          error: 'Too many checks from this connection. Please try again later.',
          code: 'TOO_MANY_CHECKS',
          retryAfterSeconds: wait,
        },
        429,
      );
    }

    const will = await store.findIssued(by);
    if (!will?.issue) return c.json({ verified: false });

    return c.json({
      verified: true,
      matchedBy: 'code' in by ? 'code' : 'file',
      will: {
        code: will.issue.code,
        testator: will.answers.testator.fullName,
        issuedAt: will.issue.issuedAt,
        pages: will.issue.pages,
      },
    });
  });
}
