/**
 * KV Cleanup Service
 *
 * General-purpose stale KV entry purge mechanism.
 * Designed as a dry-run-first admin tool (see Guidelines §14.1).
 *
 * Handles six categories of ephemeral/transient KV data:
 *
 * 1. **Rate-limit entries** (the prefixes in `LIMITS`)
 *    — a count whose window is over, or a block that has ended.
 *
 * 2. **Expired newsletter tokens** (`newsletter:*`)
 *    — unconfirmed subscriptions whose 48-hour confirmation window has passed,
 *      unless the record also says that this person opted out.
 *
 * 3. **Old contact form and consultation submissions** (`contact_form:*`, `consultation:*`)
 *    — raw KV records mirrored in the Submissions Manager; safe to purge
 *      after a configurable retention period (default: 90 days).
 *
 * 4. **Old quote request submissions** (`quote_request:*`)
 *    — same as contact form submissions.
 *
 * 5. **Stale audit trail entries** (`audit:*`)
 *    — suspension-attempt audit logs older than the retention period.
 *
 * 6. **Answers kept for a repeated request** (`idempotency:*`)
 *    — full reply bodies, of use for a day (see `idempotency.ts`). They were only
 *      taken away when the same key came again, which it hardly ever does.
 *
 * All mutations are idempotent and safe to re-run.
 * Client-profile and security-entry cleanup is handled separately by
 * `client-cleanup-service.ts`.
 */

import * as kv from './kv_store.tsx';
import { createKvRepository } from './repositories/kv-repository.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('kv-cleanup');

/** What the dashboard's System Health card shows about the last live run. */
interface LastCleanupRun {
  timestamp: string;
  totalKeysFound: number;
  totalKeysDeleted: number;
  durationMs: number;
  retentionDays: number;
  auditRetentionDays: number;
}

const cleanupState = createKvRepository<LastCleanupRun>('system:kv_cleanup:');

// ============================================================================
// Types
// ============================================================================

export interface KvCleanupOptions {
  /** If true, no deletes are performed — only a report is returned. Default: true */
  dryRun?: boolean;
  /** Retention period in days for form submissions (contact_form, quote_request). Default: 90 */
  retentionDays?: number;
  /** Retention period in days for audit trail entries (audit:*). Default: 365. Configurable separately from general retention because audit data has compliance value. */
  auditRetentionDays?: number;
}

interface CategoryResult {
  keysFound: number;
  keysDeleted: number;
  sampleKeys: string[];
}

export interface KvCleanupResult {
  dryRun: boolean;
  retentionDays: number;
  auditRetentionDays: number;
  categories: {
    rateLimits: CategoryResult;
    expiredNewsletterTokens: CategoryResult;
    oldContactForms: CategoryResult;
    oldQuoteRequests: CategoryResult;
    staleAuditEntries: CategoryResult;
    expiredReplies: CategoryResult;
  };
  totalKeysFound: number;
  totalKeysDeleted: number;
  timestamp: string;
  durationMs: number;
}

// ============================================================================
// Helpers
// ============================================================================

/**
 * Every row under a prefix, with its key (`kv.getByPrefix` returns values only).
 */
async function fetchKeyValuesByPrefix(prefix: string): Promise<{ key: string; value: unknown }[]> {
  try {
    return await kv.listByPrefix(prefix, { limit: Infinity });
  } catch (error) {
    log.error(`Failed to fetch KV entries for prefix "${prefix}"`, error);
    throw new Error(`KV fetch failed for prefix "${prefix}": ${(error as Error).message}`, {
      cause: error,
    });
  }
}

/**
 * Delete keys in batches of 100 to avoid overly large IN clauses.
 */
async function batchDelete(keys: string[]): Promise<void> {
  const BATCH = 100;
  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH);
    await kv.mdel(batch);
  }
}

/**
 * Truncate an array to at most `n` items for the sample output.
 */
function sample(keys: string[], n = 10): string[] {
  return keys.slice(0, n);
}

// ============================================================================
// Category Cleaners
// ============================================================================

/**
 * Where the limits keep their counts, and the longest window each of them counts over.
 * The keys hold email and IP addresses, so they go as soon as they are not needed.
 */
const LIMITS = [
  { prefix: 'rate_limit:', windowMs: 60 * 60 * 1000 },
  { prefix: 'ratelimit:', windowMs: 24 * 60 * 60 * 1000 },
  { prefix: 'vasco:guardrails:', windowMs: 24 * 60 * 60 * 1000 },
];

/** Counted in Postgres: `take_from_limits` the first, `check_auth_rate_limit` the other two. */
interface LimitRow {
  uses?: [at: number, amount: number][];
  lastAttempt?: number;
  blockedUntil?: number;
}

/** 0 for a row in none of these shapes, which nobody reads any more. */
const lastMoment = (row: LimitRow | null) =>
  Math.max(
    0,
    ...(row?.uses ?? []).map(([at]) => at),
    row?.lastAttempt ?? 0,
    row?.blockedUntil ?? 0,
  );

/** 1. Rate-limit entries whose window is over. */
async function cleanRateLimits(dryRun: boolean): Promise<CategoryResult> {
  const now = Date.now();
  const staleKeys: string[] = [];
  for (const { prefix, windowMs } of LIMITS) {
    for (const row of await fetchKeyValuesByPrefix(prefix)) {
      if (now - lastMoment(row.value as LimitRow | null) >= windowMs) staleKeys.push(row.key);
    }
  }

  if (!dryRun && staleKeys.length > 0) {
    await batchDelete(staleKeys);
  }

  return {
    keysFound: staleKeys.length,
    keysDeleted: dryRun ? 0 : staleKeys.length,
    sampleKeys: sample(staleKeys),
  };
}

/**
 * 2. Expired newsletter confirmation tokens — unconfirmed subscriptions
 *    whose 48-hour window has passed.
 */
async function cleanExpiredNewsletterTokens(dryRun: boolean): Promise<CategoryResult> {
  const rows = await fetchKeyValuesByPrefix('newsletter:');

  const now = Date.now();
  const fortyEightHours = 48 * 60 * 60 * 1000;
  const staleKeys: string[] = [];

  for (const row of rows) {
    const val = row.value as Record<string, unknown> | null;
    if (!val) continue;

    // Only target unconfirmed entries with an expired token window. One that
    // says when somebody opted out is the only record that they did.
    if (val.confirmed === false && val.subscribedAt && !val.unsubscribedAt) {
      const subscribedAt = new Date(val.subscribedAt as string).getTime();
      if (now - subscribedAt > fortyEightHours) {
        staleKeys.push(row.key);
      }
    }
  }

  if (!dryRun && staleKeys.length > 0) {
    await batchDelete(staleKeys);
  }

  return {
    keysFound: staleKeys.length,
    keysDeleted: dryRun ? 0 : staleKeys.length,
    sampleKeys: sample(staleKeys),
  };
}

/**
 * 3. Old contact form and consultation submissions.
 */
async function cleanOldContactForms(
  dryRun: boolean,
  retentionDays: number,
): Promise<CategoryResult> {
  const rows = [
    ...(await fetchKeyValuesByPrefix('contact_form:')),
    ...(await fetchKeyValuesByPrefix('consultation:')),
  ];

  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const staleKeys: string[] = [];

  for (const row of rows) {
    const val = row.value as Record<string, unknown> | null;
    if (!val) {
      staleKeys.push(row.key);
      continue;
    }

    const submittedAt = val.submittedAt ? new Date(val.submittedAt as string).getTime() : 0;
    if (submittedAt > 0 && submittedAt < cutoff) {
      staleKeys.push(row.key);
    }
  }

  if (!dryRun && staleKeys.length > 0) {
    await batchDelete(staleKeys);
  }

  return {
    keysFound: staleKeys.length,
    keysDeleted: dryRun ? 0 : staleKeys.length,
    sampleKeys: sample(staleKeys),
  };
}

/**
 * 4. Old quote request submissions.
 */
async function cleanOldQuoteRequests(
  dryRun: boolean,
  retentionDays: number,
): Promise<CategoryResult> {
  const rows = await fetchKeyValuesByPrefix('quote_request:');

  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const staleKeys: string[] = [];

  for (const row of rows) {
    const val = row.value as Record<string, unknown> | null;
    if (!val) {
      staleKeys.push(row.key);
      continue;
    }

    const submittedAt = val.submittedAt ? new Date(val.submittedAt as string).getTime() : 0;
    if (submittedAt > 0 && submittedAt < cutoff) {
      staleKeys.push(row.key);
    }
  }

  if (!dryRun && staleKeys.length > 0) {
    await batchDelete(staleKeys);
  }

  return {
    keysFound: staleKeys.length,
    keysDeleted: dryRun ? 0 : staleKeys.length,
    sampleKeys: sample(staleKeys),
  };
}

/**
 * 5. Stale audit trail entries (e.g. audit:suspension_attempt:*).
 */
async function cleanStaleAuditEntries(
  dryRun: boolean,
  retentionDays: number,
): Promise<CategoryResult> {
  const rows = await fetchKeyValuesByPrefix('audit:');

  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const staleKeys: string[] = [];

  for (const row of rows) {
    const val = row.value as Record<string, unknown> | null;
    if (!val) {
      staleKeys.push(row.key);
      continue;
    }

    // Audit entries may use `timestamp` or `createdAt`
    const ts = (val.timestamp || val.createdAt) as string | undefined;
    const entryTime = ts ? new Date(ts).getTime() : 0;
    if (entryTime > 0 && entryTime < cutoff) {
      staleKeys.push(row.key);
    }
  }

  if (!dryRun && staleKeys.length > 0) {
    await batchDelete(staleKeys);
  }

  return {
    keysFound: staleKeys.length,
    keysDeleted: dryRun ? 0 : staleKeys.length,
    sampleKeys: sample(staleKeys),
  };
}

/**
 * 6. Answers kept for a repeated request, once their day is over.
 */
async function cleanExpiredReplies(dryRun: boolean): Promise<CategoryResult> {
  const now = Date.now();
  const staleKeys = (await fetchKeyValuesByPrefix('idempotency:'))
    .filter((row) => !(Number((row.value as { expiresAt?: number } | null)?.expiresAt) > now))
    .map((row) => row.key);

  if (!dryRun && staleKeys.length > 0) await batchDelete(staleKeys);

  return {
    keysFound: staleKeys.length,
    keysDeleted: dryRun ? 0 : staleKeys.length,
    sampleKeys: sample(staleKeys),
  };
}

// ============================================================================
// Main Entry Point
// ============================================================================

/**
 * Run the full stale KV cleanup.
 *
 * @param options.dryRun              If true (default), no deletions — preview only.
 * @param options.retentionDays       Days to retain form submissions (default: 90).
 * @param options.auditRetentionDays  Days to retain audit trail entries (default: 365).
 */
export async function runKvCleanup(options: KvCleanupOptions = {}): Promise<KvCleanupResult> {
  const dryRun = options.dryRun ?? true;
  const retentionDays = options.retentionDays ?? 90;
  const auditRetentionDays = options.auditRetentionDays ?? 365;
  const startTime = Date.now();

  log.info(
    `Starting KV cleanup (dryRun=${dryRun}, retentionDays=${retentionDays}, auditRetentionDays=${auditRetentionDays})`,
  );

  const [
    rateLimits,
    expiredNewsletterTokens,
    oldContactForms,
    oldQuoteRequests,
    staleAuditEntries,
    expiredReplies,
  ] = await Promise.all([
    cleanRateLimits(dryRun),
    cleanExpiredNewsletterTokens(dryRun),
    cleanOldContactForms(dryRun, retentionDays),
    cleanOldQuoteRequests(dryRun, retentionDays),
    cleanStaleAuditEntries(dryRun, auditRetentionDays),
    cleanExpiredReplies(dryRun),
  ]);
  const categories = {
    rateLimits,
    expiredNewsletterTokens,
    oldContactForms,
    oldQuoteRequests,
    staleAuditEntries,
    expiredReplies,
  };
  const all = Object.values(categories);
  const totalKeysFound = all.reduce((sum, category) => sum + category.keysFound, 0);
  const totalKeysDeleted = all.reduce((sum, category) => sum + category.keysDeleted, 0);

  const durationMs = Date.now() - startTime;

  const result: KvCleanupResult = {
    dryRun,
    retentionDays,
    auditRetentionDays,
    categories,
    totalKeysFound,
    totalKeysDeleted,
    timestamp: new Date().toISOString(),
    durationMs,
  };

  log.info('KV cleanup complete', {
    dryRun,
    totalKeysFound,
    totalKeysDeleted,
    durationMs,
  });

  // Persist last run status in KV so the dashboard System Health card can display it.
  // Only live runs are persisted (dry runs are previews only).
  if (!dryRun) {
    try {
      await cleanupState.put('last_run', {
        timestamp: result.timestamp,
        totalKeysFound,
        totalKeysDeleted,
        durationMs,
        retentionDays,
        auditRetentionDays,
      });
    } catch (persistErr) {
      log.error('Failed to persist last cleanup run status (non-blocking)', persistErr);
    }
  }

  return result;
}

/**
 * Get the last live cleanup run status (for the dashboard System Health card).
 * Returns null if no live run has been performed yet.
 */
export async function getLastCleanupRun(): Promise<LastCleanupRun | null> {
  return cleanupState.get('last_run');
}
