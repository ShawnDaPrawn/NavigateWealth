import { Hono } from 'npm:hono';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import * as kv from './kv_store.tsx';
import { isSuperAdminEmail } from './constants.ts';
import { asyncHandler } from './error.middleware.ts';
import {
  PersonalInfoQuerySchema,
  PersonalInfoUpdateSchema,
  AlternativeProfileUpdateSchema,
  CreateDefaultProfileSchema,
} from './client-management-validation.ts';
import {
  syncProfileToApplication,
  extractUserIdFromProfileKey,
} from './profile-application-sync.ts';
import { deepSanitize } from './client-management-utils.ts';
import { isPlatformAdminRole, requireClientAccess } from './client-access.ts';
import { COMPLIANCE_REVIEW_PROFILE_KEY } from '../../../shared/compliance/clientComplianceReview.ts';

const app = new Hono();
const log = createModuleLogger('client-management-profile-crud');

/**
 * Fields on a profile record that the server owns. A non-admin save can neither
 * set them nor erase them (a full-replacement save used to drop whatever it did
 * not send): the stored values are carried over. `adviserId` and
 * `applicationId` decide who the client's ASSIGNED adviser is
 * (`fna-intake-adviser-resolver.ts`), which is what `client-access.ts` grants an
 * adviser access by — so a client must not be able to pick one.
 */
const SERVER_CONTROLLED_PROFILE_FIELDS = [
  'role',
  'accountStatus',
  'adviserAssigned',
  'suspended',
  'adviserId',
  'applicationId',
  'application_id',
] as const;

/**
 * Fields only staff may read or write: the firm's own assessment of the client
 * (risk rating, sanctions screening, KYC review dates — see
 * `src/shared/compliance/clientCompliance.ts`). When the caller is the client
 * themself, a save neither sets nor erases them (the stored values are carried
 * over) and a read does not return them. An adviser with access to the client
 * is not the client, so their saves keep these fields.
 */
const STAFF_ONLY_PROFILE_FIELDS = [COMPLIANCE_REVIEW_PROFILE_KEY] as const;

type RouteContext = Parameters<typeof requireClientAccess>[0];

/** The caller is the client whose record this is, and not a platform admin. */
function isClientSelfFor(c: RouteContext, userId: string | null | undefined): boolean {
  return !!userId && c.get('userId') === userId && !isPlatformAdminRole(c.get('userRole'));
}

function isClientSelf(c: RouteContext, key: string): boolean {
  return isClientSelfFor(c, extractUserIdFromProfileKey(key));
}

/**
 * The record as this caller may see it: without the staff-only fields when the
 * caller is the client. Every response in this file that carries a stored
 * profile goes through here, so a new route cannot forget one of them.
 */
function profileForCaller<T>(c: RouteContext, userId: string | null | undefined, profile: T): T {
  if (!profile || typeof profile !== 'object' || !isClientSelfFor(c, userId)) return profile;
  const copy = { ...(profile as Record<string, unknown>) };
  for (const field of STAFF_ONLY_PROFILE_FIELDS) delete copy[field];
  return copy as T;
}

async function requireProfileKeyAccess(c: Parameters<typeof requireClientAccess>[0], key: string) {
  const userId = extractUserIdFromProfileKey(key);
  if (!userId) {
    return c.json({ error: 'Invalid profile key', code: 'INVALID_PROFILE_KEY' }, 400);
  }
  return requireClientAccess(c, userId);
}

/**
 * GET /personal-info
 * Retrieve user profile from KV store
 */
app.get(
  '/personal-info',
  asyncHandler(async (c) => {
    const query = c.req.query();

    // Validate query parameters
    const { key } = PersonalInfoQuerySchema.parse(query);

    const accessDenied = await requireProfileKeyAccess(c, key);
    if (accessDenied) return accessDenied;

    log.info('Fetching profile', { key });

    // Get profile from KV store
    const profile = await kv.get(key);

    // Check if super admin by email (durable allowlist + env override)
    const isSuperAdmin =
      c.get('userId') === extractUserIdFromProfileKey(key) &&
      (c.get('userRole') === 'super_admin' || c.get('userRole') === 'super-admin');

    // If profile exists, ensure super admin has correct role
    if (profile) {
      if (isSuperAdmin && profile.role !== 'super_admin') {
        log.info('Upgrading authenticated super admin profile role');
        profile.role = 'super_admin';
        profile.accountStatus = 'approved';
        profile.adviserAssigned = true;
        await kv.set(key, profile);
      }

      log.success('Profile retrieved', {
        role: profile.role,
        isSuperAdmin,
      });

      return c.json({
        success: true,
        data: profileForCaller(c, extractUserIdFromProfileKey(key), profile),
      });
    }

    // Profile not found
    log.warn('Profile not found', { key });
    return c.json({ error: 'Profile not found' }, 404);
  }),
);

/**
 * POST /personal-info
 * Update user profile in KV store
 */
app.post(
  '/personal-info',
  asyncHandler(async (c) => {
    let body;
    try {
      log.info('=== POST /personal-info START ===');

      // Safety: Catch body parsing errors
      try {
        body = await c.req.json();
      } catch (parseError) {
        log.error('Failed to parse request body', parseError);
        return c.json(
          {
            error: 'Request Payload Too Large',
            message: 'The data being saved is too large for the server to process.',
            code: 'PAYLOAD_TOO_LARGE',
          },
          413,
        );
      }

      // Validate input
      let validated;
      try {
        validated = PersonalInfoUpdateSchema.parse(body);
      } catch (zodError: unknown) {
        const ze = zodError as { errors?: Array<{ message?: string }> };
        log.error('Validation Error', zodError);
        return c.json(
          {
            error: `VALIDATION_ERROR: ${ze.errors?.[0]?.message || 'Invalid Request Data'}`,
            details: ze.errors,
          },
          400,
        );
      }
      const { key, data, mode } = validated;

      const accessDenied = await requireProfileKeyAccess(c, key);
      if (accessDenied) return accessDenied;

      const incomingData = data as Record<string, unknown>;

      // SECURITY: privileged fields are server-controlled — role comes from the
      // super-admin allowlist, accountStatus from the status endpoint. A client
      // must not be able to escalate by writing them through a profile update.
      // Strip them unless the caller is an admin. (incomingData is the same
      // object reference spread into finalProfile below, so this is effective
      // for both the full-replacement and partial-patch paths.)
      const callerIsAdmin = isPlatformAdminRole(c.get('userRole'));
      if (!callerIsAdmin) {
        for (const privileged of SERVER_CONTROLLED_PROFILE_FIELDS) {
          delete incomingData[privileged];
        }
      }
      const callerIsClientSelf = isClientSelf(c, key);
      if (callerIsClientSelf) {
        for (const field of STAFF_ONLY_PROFILE_FIELDS) delete incomingData[field];
      }

      const keys = Object.keys(incomingData);

      // An explicit mode wins. Without one, guess from the payload's shape —
      // the original behaviour, kept for callers that send the whole record.
      // The guess is wrong for a patch of more than five changed fields (it
      // deletes the record and keeps only the patch), so every caller that
      // sends a patch must say `mode: 'merge'`.
      const hasCoreFields =
        keys.includes('firstName') && keys.includes('lastName') && keys.includes('email');
      const isBigPayload = keys.length > 5;
      const isFullProfileReplacement =
        mode === 'merge' ? false : mode === 'replace' ? true : hasCoreFields || isBigPayload;

      log.info('Analyzing update type', {
        isFullProfileReplacement,
        mode: mode ?? 'inferred',
        keyCount: keys.length,
      });

      let finalProfile = {};

      // Read the stored record once, before either path: the partial patch
      // merges over it, and a non-admin save carries the server-controlled
      // fields over from it.
      let existing: Record<string, unknown>;
      try {
        existing = ((await kv.get(key)) || {}) as Record<string, unknown>;
      } catch (readError) {
        log.error('Failed to read profile before update.', readError);
        throw new Error('Database error. Please refresh the page.', { cause: readError });
      }

      if (isFullProfileReplacement) {
        log.info('Full profile replacement detected. Deleting existing record first.', { key });

        // Delete the old record first (clean slate)
        try {
          await kv.del(key);
        } catch (delError) {
          log.error('Failed to delete existing record (non-fatal)', delError);
        }

        finalProfile = {
          ...(data as Record<string, unknown>),
          updatedAt: new Date().toISOString(),
        };
      } else {
        // Partial Patch Logic
        log.info('Partial patch detected. Merging...');
        finalProfile = {
          ...existing,
          ...(data as Record<string, unknown>),
          updatedAt: new Date().toISOString(),
        };
      }

      if (!callerIsAdmin) {
        const carried: Record<string, unknown> = {};
        for (const field of SERVER_CONTROLLED_PROFILE_FIELDS) {
          if (field in existing) carried[field] = existing[field];
        }
        finalProfile = { ...finalProfile, ...carried };
      }
      if (callerIsClientSelf) {
        const carried: Record<string, unknown> = {};
        for (const field of STAFF_ONLY_PROFILE_FIELDS) {
          if (field in existing) carried[field] = existing[field];
        }
        finalProfile = { ...finalProfile, ...carried };
      }

      // Sanitize
      try {
        const sanitized = deepSanitize(finalProfile);
        if (sanitized) {
          finalProfile = sanitized;
        }
      } catch (sanitizationError) {
        log.error('Deep sanitize failed on server', sanitizationError);
        throw new Error('Sanitization failed', { cause: sanitizationError });
      }

      // Save to KV store
      try {
        await kv.set(key, finalProfile);
      } catch (setError) {
        log.error('KV Write Failed', setError);
        throw new Error(`KV Write Failed: ${getErrMsg(setError)}`, { cause: setError });
      }

      log.success('Profile updated successfully', { key });

      // ── Phase 1: Profile → Application sync ──────────────────────────────
      const userId = extractUserIdFromProfileKey(key);
      if (userId) {
        syncProfileToApplication(userId, finalProfile as Record<string, unknown>)
          .then((result) => {
            if (result.synced) {
              log.info('Profile → Application sync triggered', {
                userId,
                fieldsUpdated: result.fieldsUpdated,
              });
            }
          })
          .catch((syncErr) => {
            log.error('Profile → Application background sync error', syncErr);
          });
      }

      return c.json({
        success: true,
        data: profileForCaller(c, extractUserIdFromProfileKey(key), finalProfile),
      });
    } catch (error) {
      log.error('Error in POST /personal-info', error);

      return c.json(
        {
          error: 'Server Error',
          message: `BACKEND_ERROR: ${getErrMsg(error)}`,
          code: 'INTERNAL_ERROR',
          details: error instanceof Error ? error.stack : undefined,
        },
        500,
      );
    }
  }),
);

/**
 * PUT /
 * Alternative update endpoint (for backward compatibility)
 */
app.put(
  '/',
  asyncHandler(async (c) => {
    const body = await c.req.json();

    // Validate input
    const validated = AlternativeProfileUpdateSchema.parse(body);
    const { userId, ...updates } = validated;

    const accessDenied = await requireClientAccess(c, userId);
    if (accessDenied) return accessDenied;

    if (!isPlatformAdminRole(c.get('userRole'))) {
      for (const privileged of SERVER_CONTROLLED_PROFILE_FIELDS) {
        delete (updates as Record<string, unknown>)[privileged];
      }
    }

    const key = `user_profile:${userId}:personal_info`;

    log.info('Updating profile (PUT)', { key });

    // Get existing profile
    const existingProfile = (await kv.get(key)) || {};

    // Merge updates (handle legacy 'surname' field)
    let updatedProfile = {
      ...existingProfile,
      ...updates,
      lastName:
        updates.lastName ||
        (updates as Record<string, unknown>).surname ||
        existingProfile.lastName,
      updatedAt: new Date().toISOString(),
    };

    // Sanitize potentially large fields
    try {
      const sanitized = deepSanitize(updatedProfile);
      if (sanitized) updatedProfile = sanitized;
    } catch (e) {
      log.error('Sanitization failed for legacy update', e);
    }

    await kv.set(key, updatedProfile);

    log.success('Profile updated (PUT)', { key });

    return c.json({
      success: true,
      data: profileForCaller(c, userId, updatedProfile),
    });
  }),
);

/**
 * POST /create-default
 * Create a default profile for a new user
 */
app.post(
  '/create-default',
  asyncHandler(async (c) => {
    const body = await c.req.json();

    // Validate input
    const { userId, email, displayName } = CreateDefaultProfileSchema.parse(body);

    const accessDenied = await requireClientAccess(c, userId);
    if (accessDenied) return accessDenied;

    const callerIsAdmin = isPlatformAdminRole(c.get('userRole'));
    const authenticatedEmail = c.get('userEmail');
    if (
      !callerIsAdmin &&
      (!authenticatedEmail || authenticatedEmail.toLowerCase() !== email.toLowerCase())
    ) {
      return c.json({ error: 'Forbidden: email does not match the authenticated user' }, 403);
    }

    const key = `user_profile:${userId}:personal_info`;

    log.info('Creating default profile', { userId, email });

    // Check if profile already exists
    const existingProfile = await kv.get(key);

    if (existingProfile) {
      log.info('Profile already exists', { userId });
      return c.json({
        success: true,
        message: 'Profile already exists',
        data: profileForCaller(c, userId, existingProfile),
      });
    }

    // ── Personnel guard ──────────────────────────────────────────────────────
    const isSuperAdmin = isSuperAdminEmail(email);
    const personnelProfile = await kv.get(`personnel:profile:${userId}`);
    if (personnelProfile && !isSuperAdmin) {
      log.info('User is personnel — skipping client profile creation', { userId });
      return c.json({
        success: true,
        message: 'Personnel account — no client profile created',
        data: {
          userId,
          email,
          role: personnelProfile.role || 'admin',
          accountStatus: 'approved',
          isPersonnel: true,
        },
      });
    }

    const role = isSuperAdmin ? 'super_admin' : 'client';

    // Parse display name
    const nameParts = displayName.trim().split(/\s+/);
    const firstName = nameParts[0] || '';
    const surname = nameParts.slice(1).join(' ') || '';

    // Create default profile
    const defaultProfile = {
      profileType: 'personal',
      userId,
      email,
      role,
      accountStatus: isSuperAdmin ? 'approved' : 'no_application',
      accountType: undefined,
      applicationStatus: 'incomplete',
      adviserAssigned: isSuperAdmin,
      personalInformation: {
        firstName,
        lastName: surname,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Save to KV store
    await kv.set(key, defaultProfile);

    log.success('Default profile created', {
      userId,
      role,
      isSuperAdmin,
    });

    return c.json({
      success: true,
      message: 'Profile created',
      data: defaultProfile,
    });
  }),
);

export default app;
