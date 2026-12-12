/**
 * POST /wills/drafts        asks for a will to be drafted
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
 */
import type { Context, Hono } from 'npm:hono';

import { assessWill } from '../../../shared/wills/index.ts';
import { aiUsageLimit } from '../server/ai-usage-limit.ts';
import { scheduleRuntimeServerIssue } from '../server/quality-issues-runtime-server.ts';
import { readAnswers } from './answers-body.ts';
import { willsModel, type AskFor } from './claude.ts';
import { DRAFT_ABANDONED, DRAFT_ABANDONED_AFTER_MS, runDraft } from './draft-job.ts';
import type { AssessmentSummary } from './draftWill.ts';
import { UnknownOwnerError, type StoredWill, type WillStore } from './store.ts';

export interface DraftsRouteOptions {
  store: WillStore;
  today: () => string;
  askFor: AskFor;
  /** Keeps work alive after the response has been sent. */
  afterResponse: (work: Promise<void>) => void;
  engineVersion: string;
  now?: () => number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN_ROLES = new Set(['admin', 'super_admin', 'super-admin']);

/** Who the guard said the caller is. */
function caller(c: Context): { id: string; isAdmin: boolean } | null {
  const read = (key: string) => (c as unknown as { get(key: string): unknown }).get(key);
  const id = read('userId');
  if (typeof id !== 'string' || !id) return null;
  return { id, isAdmin: ADMIN_ROLES.has(String(read('userRole'))) };
}

const notSignedIn = (c: Context) =>
  c.json({ error: 'Sign in to use the will builder', code: 'AUTH_REQUIRED' }, 401);

/** What a caller is shown of a stored will. The answers stay on the server. */
const publicView = (will: StoredWill) => ({
  id: will.id,
  status: will.status,
  assessment: will.assessment,
  ...(will.will ? { will: will.will } : {}),
  ...(will.findings ? { findings: will.findings } : {}),
  ...(will.failure ? { failure: will.failure } : {}),
  createdAt: will.createdAt,
  draftedAt: will.draftedAt,
});

export function registerDraftsRoutes(app: Hono, options: DraftsRouteOptions): void {
  const { store, today, askFor, afterResponse, engineVersion } = options;
  const now = options.now ?? (() => Date.now());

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

    let will: StoredWill;
    try {
      will = await store.create({
        userId: forUserId ?? who.id,
        createdBy: who.id,
        answers: read.answers,
        assessment,
        engineVersion,
        model: willsModel(),
      });
    } catch (error: unknown) {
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
      }),
    );

    return c.json(publicView(will), 202);
  });

  app.get('/wills/drafts/:id', async (c) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);

    const id = c.req.param('id');
    const notFound = () => c.json({ error: 'No such will', code: 'WILL_NOT_FOUND' }, 404);
    if (!UUID.test(id)) return notFound();

    let will = await store.get(id);
    if (!will || (will.userId !== who.id && !who.isAdmin)) return notFound();

    // A worker that was stopped mid-draft never wrote an ending. Whoever asks
    // after the draft could no longer be running writes it for it.
    const age = now() - Date.parse(will.createdAt);
    if (will.status === 'drafting' && age > DRAFT_ABANDONED_AFTER_MS) {
      await store.finish(id, { status: 'failed', failure: DRAFT_ABANDONED });
      will = (await store.get(id)) ?? will;
    }

    return c.json(publicView(will));
  });
}
