/**
 * What a caller is told when Claude gave no answer the will builder can use.
 *
 * The detail is already in the log (`claude.ts`). The caller gets a code and a
 * sentence and nothing of the provider's own words, which can carry request
 * ids and hints about the key. Every one of these is a 5xx, so the issues
 * dashboard records it (`app.ts`).
 */
import type { Context } from 'npm:hono';

import { ClaudeAnswerError, ClaudeRequestError } from './claude.ts';

/** Anything that is not Claude's failure is thrown again, for the app's own handler. */
export function claudeFailure(c: Context, error: unknown): Response {
  if (error instanceof ClaudeAnswerError) {
    console.error(`[WILLS] ${error.message}`);
    return c.json(
      { error: 'The draft could not be completed. Try again.', code: 'AI_ANSWER_UNUSABLE' },
      502,
    );
  }
  if (!(error instanceof ClaudeRequestError)) throw error;
  switch (error.problem) {
    case 'not_configured':
      return c.json({ error: 'Will drafting is not set up yet', code: 'AI_NOT_CONFIGURED' }, 503);
    case 'model_unavailable':
      return c.json(
        { error: 'Will drafting is not available right now', code: 'AI_MODEL_UNAVAILABLE' },
        502,
      );
    case 'busy':
      c.header('Retry-After', '60');
      return c.json(
        { error: 'Will drafting is busy. Try again in a minute.', code: 'AI_BUSY' },
        503,
      );
    case 'too_slow':
      return c.json(
        { error: 'The draft took too long and was stopped. Try again.', code: 'AI_TOO_SLOW' },
        504,
      );
    default:
      return c.json(
        { error: 'Will drafting is not available right now', code: 'AI_UNAVAILABLE' },
        502,
      );
  }
}
