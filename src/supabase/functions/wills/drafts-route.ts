/**
 * POST /wills/drafts        asks for a will to be drafted
 * GET  /wills/drafts        the caller's wills, newest first
 * GET  /wills/drafts/:id    says how that draft is going, and gives the will
 *
 * Drafting is several model requests and takes minutes, and the platform ends
 * a request that has sent nothing for 150 seconds. So asking for a draft does
 * not wait for it. The request checks the answers against the rules, stores
 * them as a will marked `drafting`, answers 202 with the will's id, and the
 * drafting runs after the response (`draft-job.ts`). The browser then polls
 * the second route until the status is no longer `drafting`.
 *
 * Answers with a blocker are refused here, before anything is stored or any
 * model is asked: there is no will to draft from them.
 *
 * A will is read by the person it belongs to, or by an admin. To anyone else
 * it does not exist.
 *
 * One draft runs at a time for each person. A second request while one is
 * being drafted is answered 409 with the id of the one that is running, so a
 * double tap opens the same draft and costs nothing. The table refuses a
 * second as well, for the two requests that arrive together.
 *
 * A draft is the dearest thing a client can ask this function for: several
 * requests to the largest model. So a client's requests for one are counted
 * (`CLIENT_DRAFT_LIMIT`), inside the allowance every AI route shares. The
 * count is taken only once the answers are known to make a will, so a slip
 * in the questionnaire costs none of it. An admin drafting for a client is
 * held to the shared allowance alone.
 */
import type { Hono } from 'npm:hono';

import { assessWill } from '../../../shared/wills/index.ts';
import { aiUsageLimit } from '../server/ai-usage-limit.ts';
import { checkRateLimit, type RateLimitConfig } from '../server/rateLimiter.ts';
import { retryAfterSeconds } from '../server/retry-after.ts';
import { scheduleRuntimeServerIssue } from '../server/quality-issues-runtime-server.ts';
import { readAnswers } from './answers-body.ts';
import { caller, notSignedIn, UUID, willNotFound } from './caller.ts';
import { willsModel, type AskFor } from './claude.ts';
import { DRAFT_ABANDONED, DRAFT_ABANDONED_AFTER_MS, runDraft } from './draft-job.ts';
import type { AssessmentSummary } from './draftWill.ts';
import type { TellAdviser } from './held-alert.ts';
import {
  DraftInProgressError,
  maySee,
  UnknownOwnerError,
  type StoredWill,
  type WillStore,
} from './store.ts';
import { willSummary, willView } from './will-view.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Enough to draft a will, read it, change an answer and draft it again a few
 * times in a day, and no more.
 */
export const CLIENT_DRAFT_LIMIT: RateLimitConfig = {
  maxAttempts: 5,
  windowMs: DAY_MS,
  blockDurationMs: DAY_MS,
};

/** How many of a person's wills the list gives: the newest. */
export const WILLS_LISTED = 20;

/** Whether a client may ask for another draft, and if not, when. */
export interface DraftAllowance {
  allowed: boolean;
  resetAt: Date;
}

export interface DraftsRouteOptions {
  store: WillStore;
  today: () => string;
  askFor: AskFor;
  /** Keeps work alive after the response has been sent. */
  afterResponse: (work: Promise<void>) => void;
  engineVersion: string;
  /** Counts a client's request for a draft. A test passes its own. */
  allowDraft?: (caller: string) => Promise<DraftAllowance>;
  now?: () => number;
  /** Tells the client's adviser when a draft ends held. Without it, nobody is told. */
  tellAdviser?: TellAdviser;
}

export function registerDraftsRoutes(app: Hono, options: DraftsRouteOptions): void {
  const { store, today, askFor, afterResponse, engineVersion, tellAdviser } = options;
  const now = options.now ?? (() => Date.now());
  const allowDraft =
    options.allowDraft ??
    ((caller: string) => checkRateLimit(caller, 'WILL_DRAFT', CLIENT_DRAFT_LIMIT));

  app.post('/wills/drafts', aiUsageLimit({ surface: 'wills-draft' }), async (c) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);

    const read = await readAnswers(c);
    if ('refusal' in read) return read.refusal;

    // Whose will it is: the caller's own, unless an admin names a client.
    const forUserId = read.body.forUserId;
    if (forUserId !== undefined && (typeof forUserId !== 'string' || !UUID.test(forUserId))) {
      return c.json({ error: 'forUserId is not a user id', code: 'INVALID_USER_ID' }, 400);
    }
    if (forUserId !== undefined && forUserId !== who.id && !who.isAdmin) {
      return c.json(
        { error: 'Only an admin may draft a will for someone else', code: 'FORBIDDEN_ADMIN' },
        403,
      );
    }

    const date = today();
    const full = assessWill(read.answers, date);
    const assessment: AssessmentSummary = {
      complexity: full.complexity,
      canIssue: full.canIssue,
      heldForReview: full.heldForReview,
      issues: full.issues,
    };
    if (!full.canIssue) {
      return c.json(
        {
          error: 'These answers cannot be made into a will yet',
          code: 'ANSWERS_BLOCKED',
          assessment,
        },
        422,
      );
    }

    const ownerId = forUserId ?? who.id;
    const inProgress = (willId: string) =>
      c.json(
        { error: 'A will is already being drafted', code: 'WILL_DRAFT_IN_PROGRESS', willId },
        409,
      );

    const running = await store.draftingFor(ownerId);
    if (running) {
      // A draft whose worker was stopped never wrote an ending, and would
      // otherwise stand in the way of every later one.
      if (now() - Date.parse(running.createdAt) <= DRAFT_ABANDONED_AFTER_MS) {
        return inProgress(running.id);
      }
      await store.finish(running.id, { status: 'failed', failure: DRAFT_ABANDONED });
    }

    if (!who.isAdmin) {
      const allowance = await allowDraft(`user:${who.id}`);
      if (!allowance.allowed) {
        const wait = retryAfterSeconds(allowance.resetAt, now());
        c.header('Retry-After', String(wait));
        return c.json(
          {
            error: 'You have asked for as many drafts as one day allows. Please try again later.',
            code: 'TOO_MANY_DRAFTS',
            retryAfterSeconds: wait,
          },
          429,
        );
      }
    }

    let will: StoredWill;
    try {
      will = await store.create({
        userId: ownerId,
        createdBy: who.id,
        answers: read.answers,
        assessment,
        engineVersion,
        model: willsModel(),
      });
    } catch (error: unknown) {
      if (error instanceof DraftInProgressError) {
        // Another request for the same person got there between the look
        // above and this write.
        const other = await store.draftingFor(ownerId);
        if (other) return inProgress(other.id);
        throw error;
      }
      if (!(error instanceof UnknownOwnerError)) throw error;
      return c.json({ error: 'No account exists for that person', code: 'UNKNOWN_USER' }, 404);
    }

    const requestId = c.get('requestId') as string | undefined;
    afterResponse(
      runDraft({
        store,
        willId: will.id,
        answers: read.answers,
        today: date,
        askFor,
        report: (error) =>
          scheduleRuntimeServerIssue({
            error: error instanceof Error ? error : new Error(String(error)),
            path: '/wills/drafts',
            method: 'POST',
            statusCode: 500,
            requestId,
            userId: who.id,
          }),
        ...(tellAdviser ? { tellAdviser: () => tellAdviser(will) } : {}),
      }),
    );

    return c.json(willView(will, who), 202);
  });

  app.get('/wills/drafts', async (c) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);

    c.header('Cache-Control', 'no-store');
    const wills = await store.listFor(who.id, WILLS_LISTED);
    return c.json({ wills: wills.map(willSummary) });
  });

  app.get('/wills/drafts/:id', async (c) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);

    const id = c.req.param('id');
    if (!UUID.test(id)) return willNotFound(c);

    let will = await store.get(id);
    if (!will || !maySee(will, who)) return willNotFound(c);

    // A worker that was stopped mid-draft never wrote an ending. Whoever asks
    // after the draft could no longer be running writes it for it.
    const age = now() - Date.parse(will.createdAt);
    if (will.status === 'drafting' && age > DRAFT_ABANDONED_AFTER_MS) {
      await store.finish(id, { status: 'failed', failure: DRAFT_ABANDONED });
      will = (await store.get(id)) ?? will;
    }

    return c.json(willView(will, who));
  });
}
