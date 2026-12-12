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

import { assessWill } from '../../../shared/wills/index.ts';
import { readAnswers } from './answers-body.ts';

export function registerAssessRoute(app: Hono, today: () => string): void {
  app.post('/wills/assess', async (c) => {
    const read = await readAnswers(c);
    if ('refusal' in read) return read.refusal;

    const { complexity, canIssue, heldForReview, issues } = assessWill(read.answers, today());
    return c.json({ assessment: { complexity, canIssue, heldForReview, issues } });
  });
}
