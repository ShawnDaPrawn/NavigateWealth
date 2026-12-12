/**
 * Reads a set of questionnaire answers from a request body: `{ answers }`.
 *
 * Every route that takes answers reads them here, so a body one route refuses
 * is refused by all of them, in the same words.
 */
import type { Context } from 'npm:hono';

import { WillAnswersSchema, type WillAnswers } from '../../../shared/wills/index.ts';

/** The answers, or the 400 to send back in their place. */
export async function readAnswers(
  c: Context,
): Promise<{ answers: WillAnswers } | { refusal: Response }> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return {
      refusal: c.json({ error: 'The request body is not JSON', code: 'INVALID_JSON' }, 400),
    };
  }

  const parsed = WillAnswersSchema.safeParse((body as { answers?: unknown } | null)?.answers);
  if (parsed.success) return { answers: parsed.data };
  return {
    refusal: c.json(
      {
        error: 'The answers are not in the shape the will builder expects',
        code: 'INVALID_ANSWERS',
        errors: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400,
    ),
  };
}
