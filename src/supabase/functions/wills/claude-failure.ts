/**
 * What a caller is told when Claude gave no answer the will builder can use.
 *
 * The detail is already in the log (`claude.ts`). The caller gets a code and a
 * sentence and nothing of the provider's own words, which can carry request
 * ids and hints about the key.
 *
 * A request that waited for Claude answers with one of these as a 5xx
 * (`claudeFailure`), so the issues dashboard records it (`app.ts`). A draft
 * that runs after its request was answered stores the code alone
 * (`claudeFailureCode`), and whoever polls for the will is shown it.
 */
import type { Context } from 'npm:hono';

import { ClaudeAnswerError, ClaudeRequestError } from './claude.ts';

interface Failure {
  status: 502 | 503 | 504;
  code: string;
  error: string;
  retryAfterSeconds?: number;
}

const NOT_AVAILABLE = 'Will drafting is not available right now';

function describe(error: unknown): Failure | null {
  if (error instanceof ClaudeAnswerError) {
    return {
      status: 502,
      code: 'AI_ANSWER_UNUSABLE',
      error: 'The draft could not be completed. Try again.',
    };
  }
  if (!(error instanceof ClaudeRequestError)) return null;
  switch (error.problem) {
    case 'not_configured':
      return { status: 503, code: 'AI_NOT_CONFIGURED', error: 'Will drafting is not set up yet' };
    case 'model_unavailable':
      return { status: 502, code: 'AI_MODEL_UNAVAILABLE', error: NOT_AVAILABLE };
    case 'busy':
      return {
        status: 503,
        code: 'AI_BUSY',
        error: 'Will drafting is busy. Try again in a minute.',
        retryAfterSeconds: 60,
      };
    case 'too_slow':
      return {
        status: 504,
        code: 'AI_TOO_SLOW',
        error: 'The draft took too long and was stopped. Try again.',
      };
    default:
      return { status: 502, code: 'AI_UNAVAILABLE', error: NOT_AVAILABLE };
  }
}

/** The code for Claude's failure, or null when the error is not one. */
export function claudeFailureCode(error: unknown): string | null {
  return describe(error)?.code ?? null;
}

/** Anything that is not Claude's failure is thrown again, for the app's own handler. */
export function claudeFailure(c: Context, error: unknown): Response {
  const failure = describe(error);
  if (!failure) throw error;
  if (error instanceof ClaudeAnswerError) console.error(`[WILLS] ${error.message}`);
  if (failure.retryAfterSeconds) c.header('Retry-After', String(failure.retryAfterSeconds));
  return c.json({ error: failure.error, code: failure.code }, failure.status);
}
