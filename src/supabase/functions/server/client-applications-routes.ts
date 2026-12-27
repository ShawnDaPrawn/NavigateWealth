/**
 * Client Application Routes
 * Navigate Wealth Admin Server
 *
 * Thin dispatcher for client-facing application lifecycle endpoints.
 * Handles both self-service (client) and admin "on behalf of" flows.
 *
 * Route prefix: /applications (mounted in mount-modules.ts)
 *
 * Per SS4.2: routes parse input, call service, return responses.
 * Per SS14.2: static paths registered before /:id.
 *
 * Auth (SECURITY-AUDIT C-8): all routes require a real Supabase session
 * (requireAuth). Clients may only access their own application; admins may
 * act on behalf of any user.
 *
 * Endpoints:
 *   POST  /save-progress       — Bulk save (backward compat with useOnboarding)
 *   POST  /submit              — Submit application for review
 *   POST  /step/:step          — Save a single step (per-step persistence)
 *   GET   /step/:applicationId/:step — Load a single step's data
 *   GET   /steps/:applicationId      — Load all steps
 *   GET   /:userId             — Get application by user ID
 */

import { Hono } from 'npm:hono';
import type { Context } from 'npm:hono';

import { APIError } from './error.middleware.ts';
import { requireAuth } from './auth-mw.ts';
import { clientApplicationsService, type CompletedBy } from './client-applications-service.ts';
import { createModuleLogger } from './stderr-logger.ts';

const app = new Hono();
const log = createModuleLogger('client-applications-routes');

// ── Authentication & ownership (SECURITY-AUDIT C-8) ───────────────────────────
// Every route requires a real Supabase session. Ownership is then enforced per
// route: clients may only touch their own application; admins (the
// "on behalf of" onboarding flow) may act for any user.
app.use('*', requireAuth);

const ADMIN_ROLES = new Set(['admin', 'super_admin', 'super-admin']);

function isAdminCaller(c: Context): boolean {
  return ADMIN_ROLES.has(c.get('userRole'));
}

/** True when the authenticated caller is `targetUserId` or an admin. */
function canActFor(c: Context, targetUserId: string): boolean {
  return c.get('userId') === targetUserId || isAdminCaller(c);
}

/** Who is acting, for the record. From the session: a request can name anyone. */
const actor = (c: Context): CompletedBy => ({
  type: isAdminCaller(c) ? 'admin' : 'client',
  userId: c.get('userId'),
  timestamp: new Date().toISOString(),
});

const forbidden = (c: Context) =>
  c.json({ error: 'Forbidden: you may only access your own application', code: 'FORBIDDEN' }, 403);

/**
 * Resolve an application by id and enforce ownership.
 * Returns a Response (404/403) to short-circuit with, or null when access is allowed.
 */
async function assertApplicationAccess(
  c: Context,
  applicationId: string,
): Promise<Response | null> {
  const application = await clientApplicationsService.getById(applicationId);
  if (!application) {
    return c.json({ error: 'Application not found' }, 404);
  }
  const ownerId = application.user_id as string | undefined;
  // Legacy records without user_id are only reachable by admins.
  const allowed = ownerId ? canActFor(c, ownerId) : isAdminCaller(c);
  return allowed ? null : forbidden(c);
}

// ── POST /applications/save-progress ──────────────────────────────────────────
// Backward-compatible bulk save for the existing useOnboarding hook.
// Accepts { userId, applicationData } and persists all fields at once.
// Also handles text/plain content-type from navigator.sendBeacon (which cannot
// set application/json without triggering a CORS preflight that sendBeacon
// cannot handle — see WORKAROUND below).
app.post('/save-progress', async (c) => {
  try {
    // WORKAROUND: navigator.sendBeacon cannot do CORS preflights, so the
    // frontend sends with Content-Type: text/plain to avoid preflight.
    // We parse the body as JSON regardless of content-type.
    // Proper fix: use fetch with keepalive:true everywhere (modern browsers).
    // Searchable tag: // WORKAROUND: sendBeacon-text-plain
    let body: Record<string, unknown>;
    const contentType = c.req.header('content-type') || '';
    if (contentType.includes('text/plain')) {
      const raw = await c.req.text();
      body = JSON.parse(raw);
    } else {
      body = await c.req.json();
    }
    const { userId, applicationData } = body;

    if (!userId || !applicationData) {
      return c.json({ error: 'userId and applicationData are required' }, 400);
    }

    if (!canActFor(c, userId as string)) {
      return forbidden(c);
    }

    // Get or create the application for this user (upsert pattern).
    // Previously this returned 404 if no application existed, which meant
    // every auto-save silently failed for self-service clients because
    // the AccountTypeSelectionPage never created the KV record.
    const application = await clientApplicationsService.getOrCreate(userId as string);
    const applicationId = application.id as string;
    await clientApplicationsService.saveProgress(
      applicationId,
      applicationData as Record<string, unknown>,
      userId as string,
    );

    return c.json({ success: true, data: { applicationId } });
  } catch (error: unknown) {
    if (error instanceof APIError && (error.statusCode === 400 || error.statusCode === 409)) {
      return c.json({ error: error.message, code: error.code }, error.statusCode);
    }
    log.error('save-progress error:', error);
    return c.json(
      {
        error: error instanceof Error ? error.message : 'Failed to save progress',
      },
      500,
    );
  }
});

// ── POST /applications/submit ─────────────────────────────────────────────────
// Submit a completed application for review.
app.post('/submit', async (c) => {
  try {
    const body = await c.req.json();
    const { userId, applicationData } = body;

    if (!userId) {
      return c.json({ error: 'userId is required' }, 400);
    }

    if (!canActFor(c, userId as string)) {
      return forbidden(c);
    }

    // Find the application for this user
    const application = await clientApplicationsService.getByUserId(userId);
    if (!application) {
      return c.json({ error: 'No application found for this user' }, 404);
    }

    const applicationId = application.id as string;

    // First save the final data
    if (applicationData) {
      await clientApplicationsService.saveProgress(applicationId, applicationData, userId);
    }

    // Then submit
    const result = await clientApplicationsService.submit(applicationId, actor(c));

    return c.json({ success: true, data: result.application });
  } catch (error: unknown) {
    if (error instanceof APIError && (error.statusCode === 400 || error.statusCode === 409)) {
      return c.json({ error: error.message, code: error.code }, error.statusCode);
    }
    log.error('submit error:', error);
    return c.json(
      {
        error: error instanceof Error ? error.message : 'Failed to submit application',
      },
      500,
    );
  }
});

// ── POST /applications/step/:step ─────────────────────────────────────────────
// Save a single step's form data with per-step KV persistence.
// Body: { applicationId, data }
app.post('/step/:step', async (c) => {
  try {
    const stepParam = c.req.param('step')!;
    const step = parseInt(stepParam, 10);
    const body = await c.req.json();
    const { applicationId, data } = body;

    if (!applicationId || !data) {
      return c.json({ error: 'applicationId and data are required' }, 400);
    }

    if (isNaN(step) || step < 1 || step > 5) {
      return c.json({ error: 'Step must be 1-5' }, 400);
    }

    const accessDenied = await assertApplicationAccess(c, applicationId as string);
    if (accessDenied) return accessDenied;

    const result = await clientApplicationsService.saveStep(applicationId, step, data, actor(c));

    return c.json({ success: true, data: result });
  } catch (error: unknown) {
    if (error instanceof APIError && (error.statusCode === 400 || error.statusCode === 409)) {
      return c.json({ error: error.message, code: error.code }, error.statusCode);
    }
    log.error('save step error:', error);
    return c.json(
      {
        error: error instanceof Error ? error.message : 'Failed to save step',
      },
      500,
    );
  }
});

// ── GET /applications/step/:applicationId/:step ───────────────────────────────
// Load a single step's saved data.
app.get('/step/:applicationId/:step', async (c) => {
  try {
    const applicationId = c.req.param('applicationId')!;
    const step = parseInt(c.req.param('step')!, 10);

    if (isNaN(step) || step < 1 || step > 5) {
      return c.json({ error: 'Step must be 1-5' }, 400);
    }

    const accessDenied = await assertApplicationAccess(c, applicationId);
    if (accessDenied) return accessDenied;

    const stepData = await clientApplicationsService.getStep(applicationId, step);
    return c.json({ success: true, data: stepData });
  } catch (error: unknown) {
    log.error('get step error:', error);
    return c.json(
      {
        error: error instanceof Error ? error.message : 'Failed to load step',
      },
      500,
    );
  }
});

// ── GET /applications/steps/:applicationId ────────────────────────────────────
// Load all steps for resume or admin review.
app.get('/steps/:applicationId', async (c) => {
  try {
    const applicationId = c.req.param('applicationId')!;

    const accessDenied = await assertApplicationAccess(c, applicationId);
    if (accessDenied) return accessDenied;

    const steps = await clientApplicationsService.getAllSteps(applicationId);
    return c.json({ success: true, data: steps });
  } catch (error: unknown) {
    log.error('get all steps error:', error);
    return c.json(
      {
        error: error instanceof Error ? error.message : 'Failed to load steps',
      },
      500,
    );
  }
});

// ── GET /applications/:userId ─────────────────────────────────────────────────
// Get application metadata by user ID (backward-compatible with applicationService.ts).
app.get('/:userId', async (c) => {
  try {
    const userId = c.req.param('userId')!;

    if (!canActFor(c, userId)) {
      return forbidden(c);
    }

    const application = await clientApplicationsService.getByUserId(userId);

    if (!application) {
      return c.json({ success: true, data: null });
    }

    return c.json({ success: true, data: application });
  } catch (error: unknown) {
    log.error('get application error:', error);
    return c.json(
      {
        error: error instanceof Error ? error.message : 'Failed to load application',
      },
      500,
    );
  }
});

export default app;
