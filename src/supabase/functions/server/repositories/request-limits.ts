/**
 * Limits on how often something may be asked for, counted in the database in one step.
 * The nightly cleanup (`LIMITS` in `kv-cleanup-service.ts`) clears them by their prefix.
 */
import { takeFromLimits } from '../kv_store.tsx';

export { takeFromLimits };

const HOUR_MS = 60 * 60 * 1000;

/**
 * Count one request against each of these, at most `most` in an hour. The id of the one
 * that is full, in which case nothing was counted, or null when the request may go on.
 */
export async function fullHourlyLimit(
  limits: { id: string; most: number }[],
): Promise<string | null> {
  const { full } = await takeFromLimits(
    limits.map(({ id, most }) => ({ key: `rate_limit:${id}`, most, windowMs: HOUR_MS })),
  );
  return full && full.key.slice('rate_limit:'.length);
}
