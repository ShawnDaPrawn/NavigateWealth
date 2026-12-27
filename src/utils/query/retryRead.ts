import { APIError } from '../api/client';

/**
 * Whether React Query should ask again after a failed read.
 *
 * Never after a 401 or 403, and not after an answer from `api`: it has already
 * tried a server error or a dropped connection four times over seven seconds,
 * and a refusal stays one. Doing all of that again kept a screen on "Loading"
 * for fifteen seconds, and sent a server in trouble twice the requests. The
 * exception is 546, a function stopped at its limit: `api` does not repeat that
 * one, and the next may pass.
 */
export function retryRead(failureCount: number, error: unknown): boolean {
  const status = (error as { statusCode?: number } | null)?.statusCode;
  if (status === 401 || status === 403) return false;
  if (error instanceof APIError && status !== 546) return false;
  return failureCount < 1;
}
