/**
 * Client Portal Routes
 * API endpoints for the client-facing portfolio dashboard.
 *
 * Route handlers are thin dispatchers per Guidelines §4.2:
 *   - Parse input
 *   - Call service
 *   - Return response
 *
 * All routes require authentication.
 */

import { Hono } from 'npm:hono';
import { policyRegisterList } from './policy-register.ts';
import { checkRateLimit } from './rateLimiter.ts';
import { z } from 'npm:zod@4.6.7';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { getPortfolioSummary } from './client-portal-service.ts';
import { requireAuth } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';
import { formatZodError } from './shared-validation-utils.ts';
import { submissionRows, type Submission } from './repositories/submissions-repository.ts';
import { followTasks, makeOwnTask } from './submission-tasks.ts';
import { submissionsService } from './submissions-service.ts';
import { ClientChangeRequestSchema } from './submissions-validation.ts';
import { createKvRepository } from './repositories/kv-repository.ts';

const app = new Hono();
const log = createModuleLogger('client-portal-routes');

// Root handler
app.get('/', (c) => c.json({ service: 'client-portal', status: 'active' }));

/**
 * GET /portfolio/:clientId
 * Fetch aggregated portfolio summary for a client.
 *
 * Requires authentication (Guidelines §12.2).
 * Authorisation: the authenticated user must either be the client themselves
 * (userId === clientId) or hold an admin / super_admin role.
 *
 * Returns assembled financial overview, recommendations, documents, and events.
 */
app.get('/portfolio/:clientId', requireAuth, async (c) => {
  try {
    const clientId = c.req.param('clientId')!;

    if (!clientId) {
      return c.json({ success: false, error: 'Client ID is required' }, 400);
    }

    // Authorisation gate: clients may only access their own portfolio;
    // admin / super_admin roles may access any client's portfolio.
    const userId = c.get('userId') as string | undefined;
    const userRole = c.get('userRole') as string | undefined;
    const isAdmin =
      userRole === 'admin' || userRole === 'super_admin' || userRole === 'super-admin';

    if (!isAdmin && userId !== clientId) {
      log.warn('Authorisation denied for portfolio access', { userId, clientId, userRole });
      return c.json(
        { success: false, error: 'Forbidden: You may only view your own portfolio' },
        403,
      );
    }

    log.info('Portfolio summary requested', { clientId, requestedBy: userId });

    const summary = await getPortfolioSummary(clientId);

    return c.json({ success: true, data: summary });
  } catch (error: unknown) {
    log.error('Error fetching portfolio summary:', error instanceof Error ? error.message : error);
    return c.json(
      {
        success: false,
        error: `Failed to load portfolio summary: ${error instanceof Error ? error.message : 'Unknown error'}`,
      },
      500,
    );
  }
});

// =====================================================================// COMMUNICATION PREFERENCES
// =====================================================================
/**
 * GET /comm-prefs — Load the current user's communication preferences
 */
app.get(
  '/comm-prefs',
  requireAuth,
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string | undefined;
    if (!userId) return c.json({ error: 'Unauthorized' }, 401);

    const prefs = await kv.get(`comm_prefs:${userId}`);
    return c.json({
      success: true,
      data: prefs || null,
    });
  }),
);

// Missing channels stay off. Coercion would treat the string "false" as an opt-in.
const channelPreferences = z.object({
  email: z.boolean().default(false),
  sms: z.boolean().default(false),
});

/**
 * PUT /comm-prefs — Save the current user's communication preferences
 */
app.put(
  '/comm-prefs',
  requireAuth,
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string | undefined;
    if (!userId) return c.json({ error: 'Unauthorized' }, 401);

    const body = await c.req.json();
    const transactional = channelPreferences.safeParse(body?.transactional);
    if (!transactional.success) {
      return c.json(
        { error: 'Invalid transactional preferences. Use boolean email and sms flags.' },
        400,
      );
    }
    const marketing = channelPreferences.safeParse(body?.marketing);
    if (!marketing.success) {
      return c.json(
        { error: 'Invalid marketing preferences. Use boolean email and sms flags.' },
        400,
      );
    }
    const { frequency } = body;
    if (!['realtime', 'daily', 'weekly'].includes(frequency)) {
      return c.json({ error: 'frequency must be realtime, daily, or weekly' }, 400);
    }

    const prefs = {
      userId,
      transactional: transactional.data,
      marketing: marketing.data,
      frequency,
      updatedAt: new Date().toISOString(),
    };

    await kv.set(`comm_prefs:${userId}`, prefs);
    log.info('Communication preferences saved', { userId });

    return c.json({ success: true, data: prefs });
  }),
);

// =====================================================================// ASK FOR A CHANGE TO A POLICY
// =====================================================================
/** Change requests a client may send in an hour. */
export const CHANGE_REQUESTS_PER_HOUR = 10;
const HOUR_MS = 60 * 60 * 1000;

const CHANGE_REQUEST_LIMIT = {
  maxAttempts: CHANGE_REQUESTS_PER_HOUR,
  windowMs: HOUR_MS,
  blockDurationMs: HOUR_MS,
};
const clientPolicies = createKvRepository<unknown>('policies:client:');

/**
 * `client_change_request:<clientId>:<inverted time>:<submissionId>` — which submissions are one
 * client's change requests. Submissions are keyed by id alone, so without this
 * the client's list would scan every submission.
 */
const clientChangeRequestIndex = createKvRepository<{ submissionId: string; submittedAt: string }>(
  'client_change_request:',
);

/** Past any date a request can carry (year 2286), so the inverted time is never negative. */
const INVERT_FROM = 9_999_999_999_999;

/**
 * The index key for one request: `<clientId>:<inverted time>:<submissionId>`.
 * The store reads keys in ascending order and at most 1,000 at a time, so
 * keying by inverted time puts a client's newest request first and keeps it
 * in that first read, however many they have filed.
 */
export function changeRequestIndexKey(
  clientId: string,
  submittedAt: string,
  submissionId: string,
): string {
  const time = Date.parse(submittedAt);
  const inverted = String(INVERT_FROM - (Number.isFinite(time) ? time : 0)).padStart(13, '0');
  return `${clientId}:${inverted}:${submissionId}`;
}

/** How many of a client's requests the portal lists, newest first. */
export const CHANGE_REQUESTS_SHOWN = 20;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * POST /change-requests — the signed-in client asks for a change to one of
 * their own policies. It lands in the admin Submissions inbox as a
 * `change_request` from the client portal, and makes its own task.
 *
 * The client and their email come from the session; the name the portal
 * shows is kept for display. A policy it names
 * must be one of the client's own active policies. This replaced a raw call
 * to the public POST /submissions with the anon key, which took the client id
 * from the browser and so let anyone file a request against any client.
 */
app.post(
  '/change-requests',
  requireAuth,
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string | undefined;
    if (!userId) return c.json({ success: false, error: 'Unauthorized' }, 401);

    const parsed = ClientChangeRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
        400,
      );
    }
    const input = parsed.data;

    const policies = policyRegisterList<{ id?: unknown; archived?: unknown }>(
      await clientPolicies.get(userId),
    );
    const policy = policies.find(
      (p) => p && String(p.id) === input.holdingId && p.archived !== true,
    );
    if (input.holdingId && !policy) {
      return c.json(
        { success: false, error: 'We could not find that policy on your record.' },
        404,
      );
    }

    // Reserved atomically in Postgres, so requests sent at once cannot all
    // pass on the same count. It fails closed.
    const limit = await checkRateLimit(userId, 'client-change-request', CHANGE_REQUEST_LIMIT);
    if (!limit.allowed) {
      return c.json(
        {
          success: false,
          error: 'You have sent several requests in the last hour. Please try again later.',
        },
        429,
      );
    }

    const user = c.get('user') as
      { email?: string; user_metadata?: Record<string, unknown> } | undefined;
    const email = (c.get('userEmail') as string | undefined) ?? user?.email ?? undefined;
    const name =
      input.clientName || String(user?.user_metadata?.name ?? '').trim() || email || 'Client';

    const submission = await submissionsService.create({
      type: 'change_request',
      sourceChannel: 'client_portal',
      submitterName: name,
      submitterEmail: email,
      payload: {
        ...input,
        clientId: userId,
        clientName: name,
        submittedFrom: 'client-portal',
      },
    });

    await clientChangeRequestIndex.put(
      changeRequestIndexKey(userId, submission.submittedAt, submission.id),
      {
        submissionId: submission.id,
        submittedAt: submission.submittedAt,
      },
    );

    await makeOwnTask(submission);

    log.info('Client change request created', { submissionId: submission.id, clientId: userId });
    return c.json(
      { success: true, data: { id: submission.id, submittedAt: submission.submittedAt } },
      201,
    );
  }),
);

/**
 * GET /change-requests — the signed-in client's own change requests, newest
 * first, with where each one is. Staff notes and who handles it stay in the
 * admin: the client sees the request they sent and its status.
 */
app.get(
  '/change-requests',
  requireAuth,
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string | undefined;
    if (!userId) return c.json({ success: false, error: 'Unauthorized' }, 401);

    const index = await clientChangeRequestIndex.listWithKeys(
      'a client lists their change requests',
      `${userId}:`,
    );
    const newest = index
      .map((row) => row.value)
      .filter((entry) => entry && typeof entry.submissionId === 'string')
      .sort((a, b) => text(b.submittedAt).localeCompare(text(a.submittedAt)))
      .slice(0, CHANGE_REQUESTS_SHOWN);
    const rows = await submissionRows.getMany(newest.map((entry) => entry.submissionId));

    const requests = rows.filter(
      (row): row is Submission =>
        !!row && row.type === 'change_request' && row.payload?.clientId === userId,
    );
    const data = (await followTasks(requests)).map((row) => ({
      id: row.id,
      status: row.status,
      submittedAt: row.submittedAt,
      updatedAt: row.updatedAt,
      holdingId: text(row.payload.holdingId),
      serviceLabel: text(row.payload.serviceLabel),
      provider: text(row.payload.provider),
      productName: text(row.payload.productName),
      policyNumber: text(row.payload.policyNumber),
      changeTypeLabel: text(row.payload.changeTypeLabel),
    }));

    return c.json({ success: true, data });
  }),
);

export default app;
