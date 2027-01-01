/**
 * The JSON error response an e-sign route returns from its catch block.
 *
 * A refused sign-in keeps its own status, message and code: the app goes by the code
 * when an account is suspended or still has to enter the emailed code. Anything else is
 * a 500 with the error's message, or `fallback` when the thrown value is not an Error.
 *
 * It is a plain `Response` rather than `c.json()` because an AuthError can
 * carry any numeric status, which `c.json` does not accept untyped.
 */

import { AuthError } from './auth-mw.ts';

export function authErrorResponse(err: unknown, fallback: string): Response {
  const refusal = err instanceof AuthError ? err : null;
  return new Response(
    JSON.stringify({
      error: err instanceof Error ? err.message : fallback,
      code: refusal?.code,
    }),
    {
      status: refusal?.statusCode ?? 500,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}
