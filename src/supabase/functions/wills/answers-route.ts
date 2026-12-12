/**
 * GET  /wills/answers    the caller's unfinished answers, if any are kept
 * POST /wills/answers    keeps them, or forgets them
 *
 * The questionnaire saves as a person goes, so that it can be left and picked
 * up again, on another device if they like (`saved-answers.ts`). A caller
 * reads and writes their own set and nobody else's: there is no id in the
 * path to get wrong.
 *
 * The body is `{ answers }`. An object is kept as it was sent, whatever is
 * still missing from it; `null` forgets what was kept. Nothing here judges
 * the answers. It only refuses what could not be a questionnaire: something
 * that is not an object, one made for another version of the questions, or
 * one too large to be a questionnaire at all.
 */
import type { Hono } from 'npm:hono';

import { WILL_ANSWERS_SCHEMA_VERSION } from '../../../shared/wills/index.ts';
import { caller, notSignedIn } from './caller.ts';
import { SAVED_ANSWERS_LIMIT_BYTES, type SavedAnswersStore } from './saved-answers.ts';

export function registerAnswersRoutes(app: Hono, saved: SavedAnswersStore): void {
  app.get('/wills/answers', async (c) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);

    c.header('Cache-Control', 'no-store');
    const kept = await saved.get(who.id);
    return c.json(kept ?? { answers: null, updatedAt: null });
  });

  app.post('/wills/answers', async (c) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'The request body is not JSON', code: 'INVALID_JSON' }, 400);
    }
    if (!body || typeof body !== 'object' || !('answers' in body)) {
      return c.json({ error: 'Send the answers to keep', code: 'INVALID_SAVED_ANSWERS' }, 400);
    }

    const { answers } = body as { answers: unknown };
    if (answers === null) {
      await saved.clear(who.id);
      return c.json({ answers: null, updatedAt: null });
    }
    if (typeof answers !== 'object' || Array.isArray(answers)) {
      return c.json(
        { error: 'The answers are not a questionnaire', code: 'INVALID_SAVED_ANSWERS' },
        400,
      );
    }
    if ((answers as { schemaVersion?: unknown }).schemaVersion !== WILL_ANSWERS_SCHEMA_VERSION) {
      return c.json(
        {
          error: 'These answers were made for another version of the questionnaire',
          code: 'SAVED_ANSWERS_VERSION',
        },
        400,
      );
    }

    const size = new TextEncoder().encode(JSON.stringify(answers)).length;
    if (size > SAVED_ANSWERS_LIMIT_BYTES) {
      return c.json(
        {
          error: 'These answers are too large to keep',
          code: 'SAVED_ANSWERS_TOO_LARGE',
          maxBytes: SAVED_ANSWERS_LIMIT_BYTES,
        },
        413,
      );
    }

    const kept = await saved.save(who.id, answers as Record<string, unknown>);
    return c.json({ updatedAt: kept.updatedAt });
  });
}
