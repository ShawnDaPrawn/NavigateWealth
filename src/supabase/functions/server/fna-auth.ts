/**
 * Sign-in and error answers for the needs analyses, the wills, the tax documents, the
 * client intake and the form prefill.
 *
 * The check itself is `verifyBearer` in `auth-mw.ts`, the one the whole server uses.
 * What is special here is the answer: these handlers throw, and `fnaErrorResponse` turns
 * what was thrown into the status and words their screens expect.
 *
 *   const user = await authenticateUser(c.req.header('Authorization'), 'my-module');
 */

import type { Context } from 'npm:hono';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { AuthError, verifyBearer } from './auth-mw.ts';
import { ClientAccessError } from './client-access.ts';

const log = createModuleLogger('fna-auth');

/**
 * Authenticated user shape returned by authenticateUser.
 * All FNA modules receive this consistent type.
 */
export interface FNAAuthUser {
  id: string;
  email: string;
  role: string;
}

/** The refusals that mean "sign in again". Every other one keeps its own status and code. */
const SIGN_IN_AGAIN = new Set(['AUTH_REQUIRED', 'AUTH_INVALID']);

/**
 * Who sent this request.
 *
 * @param authHeader - The raw Authorization header value (may be null or undefined)
 * @param moduleName - Named in the log (e.g. 'retirement-fna')
 * @throws Error('Unauthorized') without a valid sign-in. `AuthError` where the account may
 * not be used, or where that cannot be told: told to sign in again, a suspended person
 * would go round a loop that cannot succeed.
 */
export async function authenticateUser(
  authHeader: string | null | undefined,
  moduleName = 'fna',
): Promise<FNAAuthUser> {
  try {
    const { user, userId, role } = await verifyBearer(authHeader);
    log.info(`[${moduleName}] User authenticated`, { userId });
    return { id: userId, email: user.email || '', role };
  } catch (error: unknown) {
    if (error instanceof AuthError && !SIGN_IN_AGAIN.has(error.code)) throw error;
    if (!(error instanceof AuthError)) {
      log.error(`[${moduleName}] Unexpected auth failure`, error);
    }
    throw new Error('Unauthorized', { cause: error });
  }
}

/** True when authenticateUser rejected the request. */
export function isFnaUnauthorized(error: unknown): boolean {
  return error instanceof Error && error.message === 'Unauthorized';
}

/** Map FNA route errors to correct HTTP status (401 for auth failures). */
export function fnaErrorResponse(c: Context, error: unknown) {
  if (isFnaUnauthorized(error)) {
    return c.json({ success: false, error: 'Unauthorized' }, 401);
  }

  // Object-level authorization rejections (P1.4). A 403 with FORBIDDEN_CLIENT
  // must not be flattened into a 401: telling an adviser who is simply not
  // assigned to this client to "log in again" sends them round a loop that
  // cannot succeed, and hides a real authorization decision from the client.
  if (error instanceof ClientAccessError) {
    return c.json({ success: false, error: error.message, code: error.code }, error.statusCode);
  }

  // Account-security rejections carry their own status and code. Matched
  // structurally rather than by message text, so the reason survives to the
  // client — AuthContext.tsx keys off `code === 'TWO_FACTOR_REQUIRED'`.
  if (error instanceof AuthError) {
    return c.json(
      { success: false, error: error.message, code: error.code },
      error.statusCode as 403,
    );
  }

  if (error instanceof Error && error.name === 'FnaIntakeError' && 'status' in error) {
    const intakeError = error as { status: number; message: string };
    return c.json({ success: false, error: intakeError.message }, intakeError.status as 400);
  }

  if (error && typeof error === 'object' && 'issues' in error) {
    return c.json(
      {
        success: false,
        error: 'Validation failed',
        details: (error as { issues: unknown }).issues,
      },
      400,
    );
  }

  const message = getErrMsg(error);
  if (/not found/i.test(message)) {
    return c.json({ success: false, error: message }, 404);
  }
  if (/unauthorized|forbidden|access denied/i.test(message)) {
    return c.json({ success: false, error: message }, 403);
  }
  if (/already submitted|already accepted|cannot be (submitted|updated|accepted)/i.test(message)) {
    return c.json({ success: false, error: message }, 422);
  }

  return c.json({ success: false, error: message }, 500);
}

/** True when the user is the synthetic admin identity from anon-key auth. */
export function isSyntheticAdminUser(user: FNAAuthUser): boolean {
  return user.id === 'admin';
}

/** Client-owned intake writes require a real authenticated user JWT. */
export function requireRealUserForClientWrite(user: FNAAuthUser): void {
  if (isSyntheticAdminUser(user)) {
    throw new Error('Unauthorized');
  }
}

/** Admin intake mutations (accept, request-info) require a real user JWT. */
export function requireRealUserForIntakeAdmin(user: FNAAuthUser): void {
  requireRealUserForClientWrite(user);
}

export function isFnaAdminRole(role: string): boolean {
  return role === 'admin' || role === 'super_admin' || role === 'super-admin' || role === 'adviser';
}
