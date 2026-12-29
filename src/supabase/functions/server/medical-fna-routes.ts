/**
 * Medical FNA (Financial Needs Analysis) Backend Routes
 * Handles Medical Aid FNA calculation, storage, and versioning
 */

import { Hono } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { authenticateUser, fnaErrorResponse } from './fna-auth.ts';
import {
  assertClientAccess,
  assertStaffClientAccess,
  assertStaffRecordAccess,
} from './client-access.ts';
import { publishedAnalysisFor } from './needs-analysis-client-view.ts';
import { hasCalculatedResults, NOT_CALCULATED } from '../../../shared/fna-calculations/results.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import {
  CreateSessionSchema,
  PUBLISHED_FNA_IS_LOCKED,
  UpdateResultsSchema,
} from './fna-validation.ts';
import { formatZodError } from './shared-validation-utils.ts';
import { NetWorthSnapshotService } from './net-worth-snapshot-service.ts';
import { withStaffNames } from './needs-analysis-staff-names.ts';

const medicalFnaRoutes = new Hono();
const log = createModuleLogger('medical-fna-routes');
const snapshotService = new NetWorthSnapshotService();

/**
 * Shared shape for KV entries with date fields used in filter/sort callbacks */
interface FnaSession {
  createdAt?: string;
  publishedAt?: string;
  version?: number;
  status?: string;
  [key: string]: unknown;
}

/**
 * Get next Medical FNA version number for a client.
 *
 * Taken from the highest version already stored, NOT from how many are stored.
 * A count only counts what is still there, so after `DELETE /delete/:fnaId`
 * removed an earlier FNA the count handed back a version number that was
 * already in use — and because the version goes into the key and `kv.set`
 * upserts, the next create silently replaced a surviving record. Three
 * creates, one delete of the middle one, one more create, and the client's
 * most recent medical FNA was gone with nothing reporting a failure.
 *
 * `max + 1` cannot regress. It is still not unique under a true race — two
 * creates in flight both read the same maximum — which is why the id carries a
 * random suffix as well: the version stays the human-facing label, and
 * uniqueness is carried by a segment that does not depend on reading first.
 */
async function getNextVersionNumber(clientId: string): Promise<number> {
  // Check for both legacy (colon) and new (underscore) formats
  const legacyFnas = (await kv.getByPrefix(`medical-fna:client:${clientId}:`)) || [];
  const newFnas = (await kv.getByPrefix(`medical-fna:client_${clientId}_`)) || [];
  const versions = [...legacyFnas, ...newFnas].map((fna) =>
    Number((fna as { version?: unknown })?.version ?? 0),
  );
  const highest = versions.reduce((max, v) => (Number.isFinite(v) && v > max ? v : max), 0);
  return highest + 1;
}

// ==================== ROUTES ====================

/**
 * GET /medical-fna/health
 * Health check endpoint for Medical FNA routes
 */
medicalFnaRoutes.get('/health', async (c) => {
  log.info('📥 GET /medical-fna/health - Health check');
  return c.json({
    status: 'ok',
    module: 'medical-fna',
    routes: [
      'GET /client/:clientId',
      'GET /client/:clientId/latest-published',
      'GET /client/:clientId/auto-populate',
      'POST /create',
      'PUT /inputs/:fnaId',
      'PUT /draft/:fnaId',
      'POST /publish/:fnaId',
      'POST /unpublish/:fnaId',
      'PUT /archive/:fnaId',
      'DELETE /delete/:fnaId',
      'GET /:fnaId (catch-all)',
    ],
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /medical-fna/client/:clientId
 * Get all Medical FNA sessions for a client
 */
medicalFnaRoutes.get('/client/:clientId', async (c) => {
  try {
    log.info('📥 GET /medical-fna/client/:clientId');
    const user = await authenticateUser(c.req.header('Authorization'));

    const clientId = c.req.param('clientId')!;
    await assertStaffClientAccess(user, clientId, 'medical-fna:list');

    // Support both legacy (colon) and new (underscore) ID formats
    const legacyFnas = (await kv.getByPrefix(`medical-fna:client:${clientId}:`)) || [];
    const newFnas = (await kv.getByPrefix(`medical-fna:client_${clientId}_`)) || [];

    const fnas = [...legacyFnas, ...newFnas];

    // Sort by createdAt descending (newest first)
    fnas.sort((a: FnaSession, b: FnaSession) => {
      const dateA = new Date(a.createdAt || 0).getTime();
      const dateB = new Date(b.createdAt || 0).getTime();
      return dateB - dateA;
    });

    log.info(`✅ Found ${fnas.length} Medical FNA sessions`);
    return c.json({ success: true, data: await withStaffNames(fnas) });
  } catch (error: unknown) {
    log.error('❌ Error fetching Medical FNAs:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * GET /medical-fna/client/:clientId/latest-published
 * Get the latest published Medical FNA for a client
 */
medicalFnaRoutes.get('/client/:clientId/latest-published', async (c) => {
  try {
    log.info('📥 GET /medical-fna/client/:clientId/latest-published');
    const clientId = c.req.param('clientId')!;

    // Authenticated, and scoped to the client — the same gate as the retirement
    // and tax equivalents. This used to be OPTIONAL: no Authorization header
    // skipped every check, and an invalid token was caught and waved through
    // ("WORKAROUND: Auth bypass for backward compatibility with client
    // portal"), so anyone holding a client id could read that client's
    // published Medical FNA without signing in. Every SPA caller already goes
    // through the shared API client, which sends the session token.
    const user = await authenticateUser(c.req.header('Authorization'));
    await assertClientAccess(user, clientId, 'medical-fna:latest-published');

    // Support both legacy (colon) and new (underscore) ID formats
    const legacyFnas = (await kv.getByPrefix(`medical-fna:client:${clientId}:`)) || [];
    const newFnas = (await kv.getByPrefix(`medical-fna:client_${clientId}_`)) || [];

    const fnas = [...legacyFnas, ...newFnas];

    const publishedFnas = fnas
      .filter((fna: FnaSession) => fna.status === 'published')
      .sort((a: FnaSession, b: FnaSession) => {
        // Sort by publishedAt descending (most recent first)
        // Fallback to version if publishedAt is missing (legacy)
        const dateA = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
        const dateB = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;

        if (dateA !== dateB) {
          return dateB - dateA;
        }
        return (b.version ?? 0) - (a.version ?? 0);
      });

    const latestPublished = publishedFnas[0] || null;

    log.info(
      latestPublished
        ? `✅ Latest published Medical FNA found: ${latestPublished.id}`
        : '⚠️ No published Medical FNA',
    );
    return c.json({ success: true, data: publishedAnalysisFor(user, latestPublished) });
  } catch (error: unknown) {
    log.error('❌ Error fetching latest published Medical FNA:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * GET /medical-fna/client/:clientId/auto-populate
 * Auto-populate Medical FNA from client profile
 */
medicalFnaRoutes.get('/client/:clientId/auto-populate', async (c) => {
  try {
    log.info('📥 GET /medical-fna/client/:clientId/auto-populate');
    const user = await authenticateUser(c.req.header('Authorization'));

    const clientId = c.req.param('clientId')!;
    await assertStaffClientAccess(user, clientId, 'medical-fna:auto-populate');

    const { medicalStep1AutoPopulateFromResolver } =
      await import('./form-prefill-auto-populate.ts');
    const inputs = await medicalStep1AutoPopulateFromResolver(clientId);

    log.info('✅ Auto-population data generated');
    return c.json({ success: true, data: inputs });
  } catch (error: unknown) {
    log.error('❌ Error auto-populating:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * POST /medical-fna/create
 * Create a new Medical FNA session
 */
medicalFnaRoutes.post('/create', async (c) => {
  try {
    log.info('📥 POST /medical-fna/create');
    const user = await authenticateUser(c.req.header('Authorization'));

    const body = await c.req.json();

    // Validate input
    const parsed = CreateSessionSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ success: false, error: formatZodError(parsed.error) }, 400);
    }

    const { clientId } = parsed.data;
    // The only create route in the FNA family that never checked the caller
    // against `clientId`, although it files an FNA under that client.
    await assertStaffClientAccess(user, clientId, 'medical-fna:create');

    log.info('Creating Medical FNA for client:', { clientId });

    // Get next version
    const version = await getNextVersionNumber(clientId);

    // Create FNA session with URL-safe ID format (underscore instead of colon).
    //
    // The trailing random segment is what makes the id unique. `v${version}`
    // alone is derived from a read-then-write, so two creates in flight agree
    // on it and the second upserts over the first. Readers address this record
    // by its whole id (`GET /:fnaId` looks up `medical-fna:${fnaId}` verbatim)
    // and every listing is a prefix scan of `medical-fna:client_${clientId}_`,
    // so the extra segment is invisible to both and backward compatible with
    // ids already stored under the old shape.
    const fnaId = `client_${clientId}_v${version}_${crypto.randomUUID().slice(0, 8)}`;
    const fna = {
      id: fnaId,
      clientId,
      version,
      status: 'draft',
      // The wizard saves the adviser's answers next. A template of made-up ones stood
      // here before, and the client was shown those.
      inputs: {},
      results: null, // Not calculated yet
      createdBy: user.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Save to KV store
    await kv.set(`medical-fna:${fnaId}`, fna);

    log.info('✅ Medical FNA created:', { fnaId });
    return c.json({ success: true, data: fna });
  } catch (error: unknown) {
    log.error('❌ Error creating Medical FNA:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * PUT /medical-fna/inputs/:fnaId
 * Update Medical FNA inputs
 */
medicalFnaRoutes.put('/inputs/:fnaId', async (c) => {
  try {
    log.info('📥 PUT /medical-fna/inputs/:fnaId');
    const user = await authenticateUser(c.req.header('Authorization'));

    const fnaId = c.req.param('fnaId')!;
    const inputUpdates = await c.req.json();

    const fna = await kv.get(`medical-fna:${fnaId}`);

    if (!fna) {
      return c.json({ success: false, error: 'Medical FNA not found' }, 404);
    }

    await assertStaffRecordAccess(user, fna, 'medical-fna:update-inputs');
    if (fna.status === 'published') {
      return c.json({ success: false, error: PUBLISHED_FNA_IS_LOCKED }, 400);
    }

    // Merge inputs
    fna.inputs = {
      ...fna.inputs,
      ...inputUpdates,
    };

    fna.updatedAt = new Date().toISOString();

    await kv.set(`medical-fna:${fnaId}`, fna);

    log.info('✅ Medical FNA inputs updated');
    return c.json({ success: true, data: fna });
  } catch (error: unknown) {
    log.error('❌ Error updating Medical FNA inputs:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * PUT /medical-fna/results/:fnaId
 * Update Medical FNA results and adjustments (from client-side calculation)
 */
medicalFnaRoutes.put('/results/:fnaId', async (c) => {
  try {
    log.info('📥 PUT /medical-fna/results/:fnaId');
    const user = await authenticateUser(c.req.header('Authorization'));

    const fnaId = c.req.param('fnaId')!;
    const { results, adjustments } = await c.req.json();

    const fna = await kv.get(`medical-fna:${fnaId}`);

    if (!fna) {
      return c.json({ success: false, error: 'Medical FNA not found' }, 404);
    }

    await assertStaffRecordAccess(user, fna, 'medical-fna:update-results');
    if (fna.status === 'published') {
      return c.json({ success: false, error: PUBLISHED_FNA_IS_LOCKED }, 400);
    }

    // Validate results update
    const validationResult = UpdateResultsSchema.safeParse({ results, adjustments });
    if (!validationResult.success) {
      const errMsg = formatZodError(validationResult.error);
      log.error('❌ Validation error updating Medical FNA results:', errMsg);
      return c.json({ success: false, error: errMsg }, 400);
    }

    // Update results and adjustments
    if (results) fna.results = results;
    if (adjustments) fna.adjustments = adjustments;

    // Also support 'calculations' alias for results if provided (for backward compatibility)
    if (results) fna.calculations = results;

    fna.updatedAt = new Date().toISOString();

    await kv.set(`medical-fna:${fnaId}`, fna);

    log.info('✅ Medical FNA results updated');
    return c.json({ success: true, data: fna });
  } catch (error: unknown) {
    log.error('❌ Error updating Medical FNA results:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * One Medical FNA by id, with the key it is stored under.
 *
 * Wizard FNAs live at `medical-fna:<id>`. FNAs created from a client intake
 * live under the client (`medical-fna:client:<clientId>:<id>`), so with a
 * `clientId` hint that key is tried too. Every route below writes back to the
 * key the record was found at, and authorizes against the record's own client.
 */
async function findMedicalFna(
  fnaId: string,
  clientHint?: string | null,
): Promise<{ key: string; fna: Record<string, any> } | null> {
  const keys = [`medical-fna:${fnaId}`];
  if (clientHint) keys.push(`medical-fna:client:${clientHint}:${fnaId}`);
  for (const key of keys) {
    const fna = await kv.get(key);
    if (fna) return { key, fna };
  }
  return null;
}

/**
 * PUT /medical-fna/draft/:fnaId
 * Save Medical FNA as draft
 */
medicalFnaRoutes.put('/draft/:fnaId', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const found = await findMedicalFna(c.req.param('fnaId')!, c.req.query('clientId'));
    if (!found) return c.json({ success: false, error: 'Medical FNA not found' }, 404);
    const { key, fna } = found;

    await assertStaffRecordAccess(user, fna, 'medical-fna:draft');

    fna.status = 'draft';
    delete fna.publishedAt;
    delete fna.publishedBy;
    fna.updatedAt = new Date().toISOString();
    await kv.set(key, fna);

    log.info('Medical FNA saved as draft');
    return c.json({ success: true, data: fna });
  } catch (error: unknown) {
    log.error('Error saving Medical FNA draft:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * POST /medical-fna/publish/:fnaId
 * Publish Medical FNA (makes it visible to client)
 */
medicalFnaRoutes.post('/publish/:fnaId', async (c) => {
  try {
    // Request headers are not logged: they carry the caller's bearer token.
    const user = await authenticateUser(c.req.header('Authorization'));
    const fnaId = c.req.param('fnaId')!;
    const found = await findMedicalFna(fnaId, c.req.query('clientId'));
    if (!found) {
      log.error('Medical FNA not found:', { fnaId });
      return c.json({ success: false, error: 'Medical FNA not found' }, 404);
    }
    const { key, fna } = found;

    await assertStaffRecordAccess(user, fna, 'medical-fna:publish');
    if (!hasCalculatedResults(fna)) {
      return c.json({ success: false, error: NOT_CALCULATED }, 400);
    }

    fna.status = 'published';
    fna.publishedAt = new Date().toISOString();
    fna.publishedBy = user.id;
    fna.updatedAt = new Date().toISOString();
    await kv.set(key, fna);

    log.info('Medical FNA published:', { fnaId, clientId: fna.clientId, publishedBy: user.id });

    // Phase 4: Auto-snapshot net worth on FNA publish (fire-and-forget, §13)
    if (fna.clientId) {
      snapshotService.autoSnapshotFromKV(fna.clientId, 'medical-fna-publish').catch(() => {});
    }

    return c.json({ success: true, data: fna });
  } catch (error: unknown) {
    log.error('Error publishing Medical FNA:', { error: getErrMsg(error) });
    return fnaErrorResponse(c, error);
  }
});

/**
 * POST /medical-fna/unpublish/:fnaId
 * Unpublish Medical FNA (changes status from published back to draft)
 */
medicalFnaRoutes.post('/unpublish/:fnaId', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const found = await findMedicalFna(c.req.param('fnaId')!, c.req.query('clientId'));
    if (!found) return c.json({ success: false, error: 'Medical FNA not found' }, 404);
    const { key, fna } = found;

    await assertStaffRecordAccess(user, fna, 'medical-fna:unpublish');

    fna.status = 'draft';
    delete fna.publishedAt;
    delete fna.publishedBy;
    fna.updatedAt = new Date().toISOString();
    await kv.set(key, fna);

    log.info('Medical FNA unpublished');
    return c.json({ success: true, data: fna });
  } catch (error: unknown) {
    log.error('Error unpublishing Medical FNA:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * PUT /medical-fna/archive/:fnaId
 * Archive a Medical FNA
 */
medicalFnaRoutes.put('/archive/:fnaId', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const found = await findMedicalFna(c.req.param('fnaId')!, c.req.query('clientId'));
    if (!found) return c.json({ success: false, error: 'Medical FNA not found' }, 404);
    const { key, fna } = found;

    await assertStaffRecordAccess(user, fna, 'medical-fna:archive');

    fna.status = 'archived';
    fna.updatedAt = new Date().toISOString();
    await kv.set(key, fna);

    log.info('Medical FNA archived');
    return c.json({ success: true, data: fna });
  } catch (error: unknown) {
    log.error('Error archiving Medical FNA:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * DELETE /medical-fna/delete/:fnaId
 * Delete a Medical FNA
 */
medicalFnaRoutes.delete('/delete/:fnaId', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    // The record has to be read before it can be deleted, so there is an
    // owner to check against.
    const found = await findMedicalFna(c.req.param('fnaId')!, c.req.query('clientId'));
    if (!found) return c.json({ success: false, error: 'Medical FNA not found' }, 404);

    await assertStaffRecordAccess(user, found.fna, 'medical-fna:delete');

    await kv.del(found.key);

    log.info('Medical FNA deleted');
    return c.json({ success: true, data: null });
  } catch (error: unknown) {
    log.error('Error deleting Medical FNA:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * GET /medical-fna/:fnaId
 * Get a specific Medical FNA session. `?clientId=` also finds an FNA created
 * from a client intake (see findMedicalFna).
 * MUST BE LAST - Generic catch-all route
 */
medicalFnaRoutes.get('/:fnaId', async (c) => {
  try {
    const user = await authenticateUser(c.req.header('Authorization'));
    const found = await findMedicalFna(c.req.param('fnaId')!, c.req.query('clientId'));
    if (!found) return c.json({ success: false, error: 'Medical FNA not found' }, 404);

    await assertStaffRecordAccess(user, found.fna, 'medical-fna:read');

    return c.json({ success: true, data: found.fna });
  } catch (error: unknown) {
    log.error('Error fetching Medical FNA:', error);
    return fnaErrorResponse(c, error);
  }
});

export default medicalFnaRoutes;
