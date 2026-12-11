/**
 * POST /wills/assess
 *
 * Takes a set of questionnaire answers and says what the will rules make of
 * them: how complex the will is, whether it can be issued, whether an adviser
 * must read it first, and every finding with its wording.
 *
 * The browser runs the same rules as the client types, from the same shared
 * code. This is the server's own reading, on the server's date, and the one a
 * draft is made from: answers a browser called sound are not taken on trust.
 *
 * Nothing is stored and no model is called.
 */
import type { Hono } from 'npm:hono';

import { assessWill, WillAnswersSchema } from '../../../shared/wills/index.ts';

export function registerAssessRoute(app: Hono, today: () => string): void {
  app.post('/wills/assess', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'The request body is not JSON', code: 'INVALID_JSON' }, 400);
    }

    const answers = (body as { answers?: unknown } | null)?.answers;
    const parsed = WillAnswersSchema.safeParse(answers);
    if (!parsed.success) {
      return c.json(
        {
          error: 'The answers are not in the shape the will builder expects',
          code: 'INVALID_ANSWERS',
          errors: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
        400,
      );
    }

    const { complexity, canIssue, heldForReview, issues } = assessWill(parsed.data, today());
    return c.json({ assessment: { complexity, canIssue, heldForReview, issues } });
  });
}
