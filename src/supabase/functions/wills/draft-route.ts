/**
 * POST /wills/draft
 *
 * Drafts a will from a set of answers and returns it written out in full, or
 * says why there is none: the answers have a blocker, or two drafts failed
 * their checks and an adviser is needed. Nothing is stored yet: the PDF, the
 * verification code and the record of the will come later
 * (docs/ROADMAP.md §9d).
 *
 * It costs money and takes a minute or two, so it is metered per caller
 * (`ai-usage-limit.ts`) after the guard has said who the caller is, and the
 * whole of it has to finish inside `DRAFT_TIME_LIMIT_MS`: the platform ends a
 * request that has sent nothing for 150 seconds, and a draft that is cut off
 * there would leave the caller with an error page and no reason.
 */
import type { Hono } from 'npm:hono';

import { aiUsageLimit } from '../server/ai-usage-limit.ts';
import { readAnswers } from './answers-body.ts';
import type { AskFor } from './claude.ts';
import { claudeFailure } from './claude-failure.ts';
import { draftWill } from './draftWill.ts';

export const DRAFT_TIME_LIMIT_MS = 135_000;

export function registerDraftRoute(app: Hono, today: () => string, askFor: AskFor): void {
  app.post('/wills/draft', aiUsageLimit({ surface: 'wills-draft' }), async (c) => {
    const read = await readAnswers(c);
    if ('refusal' in read) return read.refusal;

    try {
      const ask = askFor(Date.now() + DRAFT_TIME_LIMIT_MS);
      return c.json(await draftWill(read.answers, today(), ask));
    } catch (error: unknown) {
      return claudeFailure(c, error);
    }
  });
}
