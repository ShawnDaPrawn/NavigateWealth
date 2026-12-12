/**
 * The browser's call to the public check of an issued will
 * (src/supabase/functions/wills/verify-route.ts).
 *
 * The will builder has an Edge Function of its own, so `api`, which is bound
 * to the main one, cannot reach it. The route needs no session: it is for
 * whoever holds the will. A file is never sent, only its SHA-256.
 */
import { supabaseUrl } from '../supabase/info';

export const WILLS_BASE_URL = `${supabaseUrl}/functions/v1/wills`;

/** What the check says about a will that was issued. */
export interface IssuedWill {
  code: string;
  /** The name of the person whose will it is, as the will prints it. */
  testator: string;
  issuedAt: string;
  pages: number;
}

export type WillVerification =
  { verified: true; matchedBy: 'code' | 'file'; will: IssuedWill } | { verified: false };

export const WILL_CHECK_FAILED = 'The check could not be completed. Please try again.';

/** The check did not run: the caller is over the limit, or the request failed. */
export class WillVerifyError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'WillVerifyError';
  }
}

function tooMany(retryAfterSeconds: unknown): string {
  const seconds =
    typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0 ? retryAfterSeconds : 60;
  const minutes = Math.ceil(seconds / 60);
  return `Too many checks from this connection. Please try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

export async function verifyWill(
  by: { code: string } | { hash: string },
): Promise<WillVerification> {
  let response: Response;
  try {
    response = await fetch(`${WILLS_BASE_URL}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(by),
    });
  } catch {
    throw new WillVerifyError(WILL_CHECK_FAILED, 'NETWORK');
  }

  const body = (await response.json().catch(() => null)) as
    | (Partial<{ verified: boolean; matchedBy: 'code' | 'file'; will: IssuedWill }> & {
        code?: string;
        retryAfterSeconds?: number;
      })
    | null;

  if (response.ok && body?.verified === true && body.will && body.matchedBy) {
    return { verified: true, matchedBy: body.matchedBy, will: body.will };
  }
  if (response.ok && body?.verified === false) return { verified: false };
  if (response.status === 429) {
    throw new WillVerifyError(tooMany(body?.retryAfterSeconds), 'TOO_MANY_CHECKS');
  }
  throw new WillVerifyError(WILL_CHECK_FAILED, body?.code ?? 'UNEXPECTED');
}
