/**
 * POST /wills/drafting/check
 *
 * Asks Claude one fixed question that concerns nobody, in exactly the form a
 * drafting request takes, and says whether a usable answer came back.
 *
 * The key is an Edge Function secret that no tool can read, and the model id
 * and the request's options are only proved right by a request the provider
 * accepts. This is how an operator who has just set `ANTHROPIC_API_KEY`, or
 * changed `WILLS_CLAUDE_MODEL`, finds out that drafting works before a client
 * does. It spends a few tokens, so it is metered like a draft, and it is for
 * admins whatever the client setting says.
 */
import type { Hono } from 'npm:hono';
import { z } from 'npm:zod@4.6.7';

import { aiUsageLimit } from '../server/ai-usage-limit.ts';
import { willsModel, type AskFor } from './claude.ts';
import { claudeFailure } from './claude-failure.ts';
import { adminOnly } from './client-gate.ts';

export const CHECK_TIME_LIMIT_MS = 60_000;

const CHECK_SYSTEM =
  'This is a connection check from a document drafting service. No document is being drafted. Answer with "ready" set to true.';

const CHECK_SCHEMA = {
  type: 'object',
  properties: { ready: { type: 'boolean' } },
  required: ['ready'],
  additionalProperties: false,
};

const CheckAnswer = z.object({ ready: z.boolean() });

export function registerDraftingCheckRoute(app: Hono, askFor: AskFor): void {
  app.post(
    '/wills/drafting/check',
    adminOnly,
    aiUsageLimit({ surface: 'wills-draft' }),
    async (c) => {
      try {
        const ask = askFor(Date.now() + CHECK_TIME_LIMIT_MS);
        const answer = await ask({
          purpose: 'check',
          system: CHECK_SYSTEM,
          user: 'Are you ready?',
          schema: CHECK_SCHEMA,
          read: (value) => CheckAnswer.parse(value),
        });
        return c.json({ ready: answer.ready, model: willsModel() });
      } catch (error: unknown) {
        return claudeFailure(c, error);
      }
    },
  );
}
