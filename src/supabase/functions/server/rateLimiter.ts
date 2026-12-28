// Rate Limiting Middleware for Authentication Security
// Protects against brute force attacks and abuse

import * as kv from './kv_store.tsx';
import { createKvRepository } from './repositories/kv-repository.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { createClient } from './supabase-sdk.ts';

const log = createModuleLogger('rate-limiter');

const getSupabase = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

export interface RateLimitConfig {
  maxAttempts: number;
  windowMs: number;
  blockDurationMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
  blocked: boolean;
  reason?: string;
}

// Predefined rate limit configurations
export const RATE_LIMITS = {
  LOGIN: {
    maxAttempts: 5, // 5 attempts
    windowMs: 15 * 60 * 1000, // per 15 minutes
    blockDurationMs: 30 * 60 * 1000, // block for 30 minutes after exceeding
  },
  SIGNUP: {
    maxAttempts: 3, // 3 attempts
    windowMs: 60 * 60 * 1000, // per hour
    blockDurationMs: 60 * 60 * 1000, // block for 1 hour
  },
  PASSWORD_RESET: {
    maxAttempts: 3, // 3 attempts
    windowMs: 60 * 60 * 1000, // per hour
    blockDurationMs: 60 * 60 * 1000, // block for 1 hour
  },
  EMAIL_VERIFICATION: {
    maxAttempts: 5, // 5 attempts
    windowMs: 60 * 60 * 1000, // per hour
    blockDurationMs: 30 * 60 * 1000, // block for 30 minutes
  },
} as const;

/**
 * The bucket key for an email address: trimmed and lower-cased.
 *
 * GoTrue matches addresses case-insensitively, so a limit keyed on the raw
 * string gave every spelling of one account its own budget — `Victim@x.com`,
 * `victim@X.com` and ` victim@x.com` were three fresh sets of five guesses
 * against the same password. Every per-email limit must key on this.
 */
export function normalizeRateLimitEmail(email: unknown): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/**
 * Check rate limit for a specific identifier (email or IP)
 * Returns whether the request is allowed and remaining attempts
 */
export async function checkRateLimit(
  identifier: string,
  action: string,
  config: RateLimitConfig,
): Promise<RateLimitResult> {
  const now = Date.now();

  try {
    const { data, error } = await getSupabase().rpc('check_auth_rate_limit_91ed8379', {
      p_identifier: identifier,
      p_action: action,
      p_max_attempts: config.maxAttempts,
      p_window_ms: config.windowMs,
      p_block_duration_ms: config.blockDurationMs,
    });
    if (error || !data) throw error || new Error('Empty rate-limit decision');

    const decision = data as {
      allowed: boolean;
      remaining: number;
      resetAt: number;
      blocked: boolean;
    };
    const minutes = Math.max(1, Math.ceil((decision.resetAt - now) / 60_000));
    return {
      allowed: decision.allowed,
      remaining: decision.remaining,
      resetAt: new Date(decision.resetAt),
      blocked: decision.blocked,
      reason: decision.blocked
        ? `Too many attempts. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
        : undefined,
    };
  } catch (error) {
    log.error('Rate limit check failed (failing closed)', error);
    return {
      allowed: false,
      remaining: 0,
      resetAt: new Date(now + config.windowMs),
      blocked: true,
      reason: 'Unable to validate request rate. Please try again later.',
    };
  }
}

/**
 * Take back the one attempt that `checkRateLimit` just counted, because no
 * password was tried. A count that another attempt has changed meanwhile is read
 * again, so nobody else's attempt is lost.
 */
export async function returnAttempt(identifier: string, action: string): Promise<void> {
  const counts = createKvRepository<{ attempts?: number }>(`ratelimit:${action}:`);
  try {
    for (let tries = 0; tries < 3; tries += 1) {
      const stored = await counts.get(identifier);
      const attempts = stored?.attempts ?? 0;
      if (attempts < 1) return;
      const less = { ...stored, attempts: attempts - 1 };
      if (await counts.putIf(identifier, less, 'attempts', String(attempts))) return;
    }
  } catch (error) {
    log.warn('Failed to return an attempt', { error: String(error) });
  }
}

/**
 * Record a successful authentication (clears rate limit)
 */
export async function clearRateLimit(identifier: string, action: string): Promise<void> {
  const key = `ratelimit:${action}:${identifier}`;
  const blockKey = `ratelimit:block:${action}:${identifier}`;

  try {
    await kv.del(key);
    await kv.del(blockKey);
  } catch (error) {
    log.warn('Failed to clear rate limit', { error: String(error) });
  }
}
