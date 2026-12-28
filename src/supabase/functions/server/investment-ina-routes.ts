/**
 * Investment Needs Analysis (INA) Backend Routes
 * Handles Goal-Based Investment Planning calculation, storage, and versioning
 */

import { Hono } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { authenticateUser, fnaErrorResponse } from './fna-auth.ts';
import { assertClientAccess, assertStaffClientAccess } from './client-access.ts';
import { publishedAnalysisFor } from './needs-analysis-client-view.ts';
import { hasCalculatedResults, NOT_CALCULATED } from '../../../shared/fna-calculations/results.ts';
import { SaveInvestmentSessionSchema } from './fna-validation.ts';
import { formatZodError } from './shared-validation-utils.ts';
import { versionSuffix } from './fna-versioning.ts';
import {
  readSession,
  removeSession,
  sessionOwner,
  withPublished,
  writeSession,
} from './fna-client-scoped-sessions.ts';
import { withStaffNames } from './needs-analysis-staff-names.ts';
import {
  getNextVersionNumber,
  autoPopulateFromProfile,
  calculateInvestmentINA,
  INACalculationError,
  type VersionedSession,
} from './investment-ina-calculations.ts';

const investmentInaRoutes = new Hono();
const log = createModuleLogger('investment-ina-routes');
const PREFIX = 'investment-ina';
const NOT_FOUND = 'Investment INA session not found';

// Root handlers
investmentInaRoutes.get('/', (c) => c.json({ service: 'investment-ina', status: 'active' }));
investmentInaRoutes.get('', (c) => c.json({ service: 'investment-ina', status: 'active' }));

// ==================== ROUTES ====================

/**
 * GET /investment-ina/client/:clientId/auto-populate
 * Auto-populate INA inputs from client profile
 */
investmentInaRoutes.get('/client/:clientId/auto-populate', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const clientId = c.req.param('clientId')!;
    await assertStaffClientAccess(user, clientId, 'investment-ina:auto-populate');

    const inputs = await autoPopulateFromProfile(clientId);

    return c.json({ success: true, data: inputs });
  } catch (error: unknown) {
    log.error('❌ Error auto-populating Investment INA:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * POST /investment-ina/client/:clientId/calculate
 * Calculate INA results
 */
investmentInaRoutes.post('/client/:clientId/calculate', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const clientId = c.req.param('clientId')!;
    await assertStaffClientAccess(user, clientId, 'investment-ina:calculate');

    const inputs = await c.req.json();

    log.info('📊 Calculating Investment INA for client:', { clientId });

    const results = calculateInvestmentINA(inputs);

    return c.json({ success: true, data: results });
  } catch (error: unknown) {
    // Inputs the engine refuses (an over-allocated investment, a risk profile
    // with no return): the adviser can fix these, so say what is wrong.
    if (error instanceof INACalculationError) {
      return c.json({ success: false, error: error.message, problems: error.problems }, 400);
    }
    log.error('❌ Error calculating Investment INA:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * POST /investment-ina/client/:clientId/save
 * Save INA session (draft or published)
 */
investmentInaRoutes.post('/client/:clientId/save', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const clientId = c.req.param('clientId')!;
    await assertStaffClientAccess(user, clientId, 'investment-ina:save');

    const body = await c.req.json();

    // Validate input per §4.2 / fna-validation.ts
    const validationResult = SaveInvestmentSessionSchema.safeParse(body);
    if (!validationResult.success) {
      const errMsg = formatZodError(validationResult.error);
      log.warn(`Validation failed for Investment INA save: ${errMsg}`);
      return c.json({ success: false, error: errMsg }, 400);
    }

    const { inputs, results, status } = validationResult.data;
    if (status === 'published' && !results) {
      return c.json({ success: false, error: NOT_CALCULATED }, 400);
    }

    const version = await getNextVersionNumber(clientId);
    // `-${versionSuffix()}` is what makes this id unique. `v${version}` comes
    // from a read-then-write, so two saves whose reads overlap agree on it and
    // the second upserts over the first. Readers are unaffected: the whole id
    // goes into the key verbatim and `sessionId.split('-v')[0]` still yields
    // the client id, so the by-id lookup and the delete keep working — for ids
    // already stored under the old two-part shape as well.
    const sessionId = `${clientId}-v${version}-${versionSuffix()}`;

    const session = {
      id: sessionId,
      clientId,
      version,
      status: status || 'draft',
      inputs,
      results,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      publishedAt: status === 'published' ? new Date().toISOString() : undefined,
      publishedBy: status === 'published' ? user.id : undefined,
    };

    const key = `investment-ina:client:${clientId}:${sessionId}`;
    await kv.set(key, session);

    log.info(`✅ Investment INA saved: ${key} (${status})`);

    return c.json({ success: true, data: session });
  } catch (error: unknown) {
    log.error('❌ Error saving Investment INA:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * GET /investment-ina/client/:clientId/sessions
 * Get all INA sessions for a client
 */
investmentInaRoutes.get('/client/:clientId/sessions', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const clientId = c.req.param('clientId')!;
    await assertStaffClientAccess(user, clientId, 'investment-ina:sessions');

    const sessions = await kv.getByPrefix(`investment-ina:client:${clientId}:`);

    // Sort by version descending
    const sorted = (sessions || []).sort(
      (a: VersionedSession, b: VersionedSession) => b.version - a.version,
    );

    return c.json({ success: true, data: await withStaffNames(sorted) });
  } catch (error: unknown) {
    log.error('❌ Error fetching Investment INA sessions:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * GET /investment-ina/client/:clientId/latest-published
 * Get latest published INA for a client
 */
investmentInaRoutes.get('/client/:clientId/latest-published', async (c) => {
  try {
    const clientId = c.req.param('clientId')!;

    // Authenticated, and scoped to the client — the same gate as the retirement
    // and tax equivalents. This used to be OPTIONAL: no Authorization header
    // skipped every check, and an invalid token was caught and waved through
    // ("WORKAROUND: Auth bypass for backward compatibility with client
    // portal"), so anyone holding a client id could read that client's
    // published Investment INA without signing in. Every SPA caller already goes
    // through the shared API client, which sends the session token.
    const user = await authenticateUser(c.req.header('Authorization'));
    await assertClientAccess(user, clientId, 'investment-ina:latest-published');

    const sessions = await kv.getByPrefix(`investment-ina:client:${clientId}:`);

    const published = (sessions || [])
      .filter((s: VersionedSession) => s.status === 'published')
      .sort((a: VersionedSession, b: VersionedSession) => b.version - a.version);

    const latest = published[0] || null;

    log.info(
      latest
        ? `✅ Latest published Investment INA found: ${latest.id}`
        : '⚠️ No published Investment INA',
    );
    return c.json({ success: true, data: publishedAnalysisFor(user, latest) });
  } catch (error: unknown) {
    log.error('❌ Error fetching latest published Investment INA:', error);
    // fnaErrorResponse, not a flat 500: this route now authenticates, and an
    // expired session must come back as 401 so the API client refreshes and
    // retries instead of the page quietly showing no published INA.
    return fnaErrorResponse(c, error);
  }
});

/**
 * GET /investment-ina/session/:sessionId
 * Get specific INA session by ID. `?clientId=` names the client of a session
 * whose id does not (one made from a client intake) — see
 * fna-client-scoped-sessions.ts.
 */
investmentInaRoutes.get('/session/:sessionId', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const sessionId = c.req.param('sessionId')!;
    const clientId = sessionOwner(sessionId, c.req.query('clientId'));
    await assertStaffClientAccess(user, clientId, 'investment-ina:session-read');

    const session = await readSession(PREFIX, clientId, sessionId);
    if (!session) return c.json({ success: false, error: NOT_FOUND }, 404);

    return c.json({ success: true, data: session });
  } catch (error: unknown) {
    log.error('❌ Error fetching Investment INA session:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * PUT /investment-ina/session/:sessionId/publish
 * Publish a session, so the client sees it.
 */
investmentInaRoutes.put('/session/:sessionId/publish', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const sessionId = c.req.param('sessionId')!;
    const clientId = sessionOwner(sessionId, c.req.query('clientId'));
    await assertStaffClientAccess(user, clientId, 'investment-ina:session-publish');

    const session = await readSession(PREFIX, clientId, sessionId);
    if (!session) return c.json({ success: false, error: NOT_FOUND }, 404);

    if (!hasCalculatedResults(session)) {
      return c.json({ success: false, error: NOT_CALCULATED }, 400);
    }
    const updated = withPublished(session, true, user.id);
    await writeSession(PREFIX, clientId, sessionId, updated);
    return c.json({ success: true, data: updated });
  } catch (error: unknown) {
    log.error('❌ Error publishing Investment INA session:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * PUT /investment-ina/session/:sessionId/unpublish
 * Return a published session to a draft.
 */
investmentInaRoutes.put('/session/:sessionId/unpublish', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const sessionId = c.req.param('sessionId')!;
    const clientId = sessionOwner(sessionId, c.req.query('clientId'));
    await assertStaffClientAccess(user, clientId, 'investment-ina:session-unpublish');

    const session = await readSession(PREFIX, clientId, sessionId);
    if (!session) return c.json({ success: false, error: NOT_FOUND }, 404);
    if (session.status !== 'published') {
      return c.json({ success: false, error: 'Investment INA session is not published' }, 400);
    }

    const updated = withPublished(session, false, user.id);
    await writeSession(PREFIX, clientId, sessionId, updated);
    return c.json({ success: true, data: updated });
  } catch (error: unknown) {
    log.error('❌ Error unpublishing Investment INA session:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * DELETE /investment-ina/session/:sessionId
 * Delete an Investment INA session. 404 when there is none: this used to
 * answer success for any id, so deleting an intake draft (whose id does not
 * name its client) reported success and deleted nothing.
 */
investmentInaRoutes.delete('/session/:sessionId', async (c) => {
  try {
    log.info('📥 DELETE /investment-ina/session/:sessionId');
    const user = await authenticateUser(c.req.header('Authorization'));
    const sessionId = c.req.param('sessionId')!;
    const clientId = sessionOwner(sessionId, c.req.query('clientId'));
    await assertStaffClientAccess(user, clientId, 'investment-ina:session-delete');

    if (!(await removeSession(PREFIX, clientId, sessionId))) {
      return c.json({ success: false, error: NOT_FOUND }, 404);
    }

    log.info('✅ Investment INA session deleted:', { sessionId });
    return c.json({ success: true });
  } catch (error: unknown) {
    log.error('❌ Error deleting Investment INA session:', error);
    return fnaErrorResponse(c, error);
  }
});

export default investmentInaRoutes;
