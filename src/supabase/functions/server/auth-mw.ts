/**
 * Auth Middleware
 *
 * Provides authentication and authorization guards for routes.
 *
 * Bundler Stability Fix 3.3.3
 */

import { Context, Next } from 'npm:hono';
import { createClient } from './supabase-sdk.ts';
import { logger } from './stderr-logger.ts';
import { requiresStaffFactor } from './staff-two-factor-policy.ts';
import { resolveTrustedRole } from './constants.ts';
import * as kv from './kv_store.tsx';
import { readTokenIssuedAt, readTokenSessionId } from './jwt-claims.ts';
import { noteRequestActor } from './request-context.ts';
import { isStaffRole, type AssignableModule } from '../../../shared/personnel-permissions.ts';
import {
  actionFor,
  allows,
  EVERY_ADMIN,
  modulesFor,
  namesAFunction,
  type Needed,
} from './admin-modules.ts';
import { wholeAddress } from './mounted-address.ts';
import {
  permissionRecords,
  type PermissionSet,
} from './repositories/personnel-permissions-repository.ts';
import {
  TWO_FACTOR_GRACE_MS,
  sessionTwoFactorVerifiedAt,
} from './repositories/two-factor-session-repository.ts';

declare module 'npm:hono' {
  interface ContextVariableMap {
    userId: string;
    userRole: string;
    user: unknown;
    requestId: string;
    userEmail: string | undefined;
    profile: unknown;
  }
}

// Lazy Supabase client — must NOT be top-level to avoid deployment crashes in edge functions.
const getSupabase = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

/**
 * Authentication Error Class
 */
export class AuthError extends Error {
  constructor(
    message: string,
    public statusCode: number = 401,
    public code: string = 'AUTH_ERROR',
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

/**
 * The ONE account-security policy: reject deleted, suspended, stale-2FA and
 * REVOKED-SESSION accounts. Exported so `fna-auth.ts` applies the same rules
 * rather than a second, weaker copy — a suspended user was previously still
 * able to reach every route behind the FNA gateway (14 modules covering FNA,
 * tax, estate, wills and form-prefill), because that gateway validated the
 * token and stopped there.
 *
 * Do not fork this. Two divergent account-security policies is precisely the
 * drift that produced S12.
 *
 * SESSION REVOCATION (`sessionsValidFrom`)
 * ----------------------------------------
 * A password change must invalidate every session that existed before it —
 * otherwise the credential rotation that a compromised user performs leaves
 * the attacker's stolen session alive, which is the one outcome the change was
 * meant to prevent.
 *
 * GoTrue can revoke refresh tokens, but only for a session whose JWT the
 * caller holds: `auth.admin.signOut(jwt, scope)` takes an access token, not a
 * user id. That covers the self-service path and NOT an administrator
 * resetting someone else's password. So revocation is enforced here as well,
 * where every authenticated route already passes: `security:{userId}` carries
 * a `sessionsValidFrom` stamp, and any access token minted before it is
 * refused. Both halves are used together — the GoTrue call kills the refresh
 * token so the session cannot be renewed, this check kills the access token
 * already in the attacker's hands before it expires.
 *
 * `verifyBearer` below is the only caller that holds a token, and it passes the `iat`.
 * The parameter stays optional, and null still fails OPEN: a caller that genuinely
 * cannot produce an `iat` must not lock every user out on the first password change
 * anyone performs. `session-revocation.test.ts` pins the behaviour.
 *
 * TWO-FACTOR IS CHECKED PER SIGN-IN (`sessionId`)
 * -----------------------------------------------
 * For an account with 2FA on, THIS session must have passed 2FA within the
 * grace window. It used to be enough that the ACCOUNT had — one
 * `last2faVerifiedAt` on `security:{userId}` — so a second sign-in with a
 * stolen password inherited the owner's verification and was never asked for
 * a code. `sessionId` is GoTrue's `session_id` claim (`readTokenSessionId`).
 * Unlike `iat`, a missing one fails CLOSED for 2FA accounts: failing open here
 * would be the bypass this parameter exists to remove.
 *
 * Naming the two role guards adjacently in prose is deliberately avoided here:
 * `auth-middleware-cost.test.ts` greps this source for the redundant
 * `requireAuth`-then-role-guard pairing, and a comment containing that literal
 * sequence reads to it as a real route registration.
 */
export async function enforceAccountSecurity(
  userId: string,
  issuedAtSeconds?: number | null,
  sessionId?: string | null,
  trustedRole?: string,
): Promise<void> {
  let status: Record<string, unknown> | null;
  try {
    status = (await kv.get(`security:${userId}`)) as Record<string, unknown> | null;
  } catch (error) {
    logger.error('Account security state lookup failed', error);
    throw new AuthError(
      'Security status is temporarily unavailable',
      503,
      'SECURITY_STATE_UNAVAILABLE',
    );
  }

  // The staff policy also covers an account with no personal preferences.
  status ??= {};
  if (status.deleted === true) {
    throw new AuthError('Account is closed', 403, 'ACCOUNT_DELETED');
  }
  if (status.suspended === true) {
    throw new AuthError('Account is suspended', 403, 'ACCOUNT_SUSPENDED');
  }
  const sessionsValidFrom =
    typeof status.sessionsValidFrom === 'string'
      ? Date.parse(status.sessionsValidFrom)
      : Number.NaN;
  if (
    Number.isFinite(sessionsValidFrom) &&
    typeof issuedAtSeconds === 'number' &&
    Number.isFinite(issuedAtSeconds)
  ) {
    // One second of slack: `iat` has second granularity, so a token minted in
    // the same second as the stamp is the NEW session, not an old one.
    if (issuedAtSeconds * 1000 < sessionsValidFrom - 1000) {
      throw new AuthError(
        'Your session ended because the account password changed. Please sign in again.',
        401,
        'SESSION_REVOKED',
      );
    }
  }

  if (status.twoFactorEnabled === true || requiresStaffFactor(trustedRole)) {
    let verifiedAt: number | null = null;
    if (typeof sessionId === 'string' && sessionId) {
      try {
        verifiedAt = await sessionTwoFactorVerifiedAt(userId, sessionId);
      } catch (error) {
        logger.error('Two-factor session lookup failed', error);
        throw new AuthError(
          'Security status is temporarily unavailable',
          503,
          'SECURITY_STATE_UNAVAILABLE',
        );
      }
    }
    if (verifiedAt === null || Date.now() - verifiedAt >= TWO_FACTOR_GRACE_MS) {
      throw new AuthError('Two-factor verification required', 403, 'TWO_FACTOR_REQUIRED');
    }
  }
}

/**
 * Context key for a verification a guard has ALREADY performed in this request
 * (token checked with GoTrue, account-security state enforced, role resolved).
 * Both `getAuthContext` and the guards reuse it for the same bearer token, so a
 * request verifies once however many of them it passes through: a router-wide
 * `requireAuth` in front of a route's `requireAdmin`, or a guarded handler that
 * also calls `getAuthContext`. `requirePrimaryAuth` never sets it: it skips the
 * account-state gate, so its result is not a full verification.
 */
const VERIFIED_AUTH = 'verifiedAuth';
/** Where the sign-in check leaves what the caller may do on this route (`callerMay`). */
const MAY = 'callerMay';
type May = (needed: Needed, module?: AssignableModule) => boolean;

interface VerifiedAuth {
  user: any;
  userId: string;
  role: string;
  token: string;
}

/**
 * The user a token belongs to.
 *
 * A refused token is an everyday answer: an old tab, or a visitor with only the
 * public key. A sign-in service that does not answer is not the caller's doing:
 * they get a 503, which the app asks again, not "your session has expired".
 */
async function verifiedUser(token: string) {
  const { data, error } = await getSupabase().auth.getUser(token);
  if (data.user && !error) return data.user;

  if (error?.name === 'AuthRetryableFetchError') {
    logger.error('The sign-in service did not answer', error);
    throw new AuthError(
      'Your sign-in could not be checked. Please try again in a minute.',
      503,
      'AUTH_UNAVAILABLE',
    );
  }
  logger.warn('Session refused', { reason: error?.message });
  throw new AuthError('Invalid or expired session', 401, 'AUTH_INVALID');
}

/**
 * Check a bearer token in full: whose it is, that the account may be used, and which
 * role it has. Every guard of the server ends here, so there is one answer to each of
 * those questions. Throws `AuthError`.
 *
 * `checkAccount: false` is for `requirePrimaryAuth` alone.
 */
export async function verifyBearer(
  authHeader: string | undefined,
  { checkAccount = true } = {},
): Promise<VerifiedAuth> {
  if (!authHeader?.startsWith('Bearer ')) {
    throw new AuthError('Unauthorized', 401, 'AUTH_REQUIRED');
  }
  const token = authHeader.split(' ')[1];
  const user = await verifiedUser(token);

  // Resolve role from trusted sources only (super-admin allowlist,
  // app_metadata, NW_ADMIN_EMAILS) — privileged values in client-editable
  // user_metadata are NOT honoured. See resolveTrustedRole in constants.ts.
  const role = resolveTrustedRole(user);
  if (checkAccount) {
    await enforceAccountSecurity(
      user.id,
      readTokenIssuedAt(token),
      readTokenSessionId(token),
      role,
    );
  }

  // The audit trail reads the verified principal from here (request-context.ts).
  noteRequestActor({ id: user.id, role, email: user.email ?? undefined });
  return { user, userId: user.id, role, token };
}

/** What an earlier guard of this request found, when it checked this same token. */
function alreadyVerified(c: Context, authHeader: string | undefined): VerifiedAuth | undefined {
  const verified = c.get(VERIFIED_AUTH) as VerifiedAuth | undefined;
  return verified && authHeader === `Bearer ${verified.token}` ? verified : undefined;
}

/**
 * What a colleague's role is on a route of a module they were not given, or for an action
 * they were not given in it: none. No check of a role knows these words, so every one of
 * them says no.
 */
export const WITHOUT_MODULE = 'without-module';
export const WITHOUT_ACTION = 'without-action';

/** The answer to an action that a colleague was not given. */
export const NOT_GIVEN = {
  error: 'Your access to this part of the admin does not include this. Ask a super admin.',
  code: 'FORBIDDEN_ACTION',
};

const NO_ACCESS: Record<string, { error: string; code: string } | undefined> = {
  [WITHOUT_MODULE]: {
    error: 'You do not have access to this part of the admin. Ask a super admin if you need it.',
    code: 'FORBIDDEN_MODULE',
  },
  [WITHOUT_ACTION]: NOT_GIVEN,
};

/**
 * The role this person has on this route.
 *
 * A super admin decides per colleague which modules they may open, and what they may do in
 * each. For that (`admin-modules.ts`) a colleague has the role of their account. For anything
 * else they are somebody who is signed in, and no more: what is their own stays open to them,
 * as it does to a client.
 */
async function roleHere(c: Context, { userId, role }: VerifiedAuth): Promise<string> {
  if (role === 'super_admin') c.set(MAY, () => true);
  if (!isStaffRole(role) || role === 'super_admin') return role;
  const address = wholeAddress(c);
  const needs = namesAFunction(address) ? modulesFor(c.req.method, address) : EVERY_ADMIN;
  if (needs === EVERY_ADMIN) return role;

  let modules: PermissionSet['modules'] | undefined;
  try {
    modules = (await permissionRecords.get(userId))?.modules;
  } catch (error) {
    logger.error('Module access lookup failed', error);
    throw new AuthError(
      'Your access could not be checked. Please try again in a minute.',
      503,
      'MODULE_ACCESS_UNAVAILABLE',
    );
  }
  const open = (needs ?? []).filter((module) => modules?.[module]?.access === true);
  if (!modules || open.length === 0) return WITHOUT_MODULE;
  const may: May = (needed, module) =>
    allows(module ? open.filter((one) => one === module) : open, modules, needed);
  c.set(MAY, may);
  return may(actionFor(c.req.method, address)) ? role : WITHOUT_ACTION;
}

/**
 * Whether the caller may also do this, for a route that does more than one thing: saving an
 * article can publish it. With a module: whether that module lets them, on a route that it
 * shares with another. Only after `requireAdmin`.
 */
export const callerMay = (c: Context, needed: Needed, module?: AssignableModule): boolean =>
  (c.get(MAY) as May | undefined)?.(needed, module) ?? false;

/**
 * Who sent this request, and which role they have on this route. Throws AuthError on
 * failure: for handlers that answer in their own words.
 */
export async function getAuthContext(c: Context): Promise<VerifiedAuth> {
  const authHeader = c.req.header('Authorization');
  const earlier = alreadyVerified(c, authHeader);
  if (earlier) return earlier;

  const verified = await verifyBearer(authHeader);
  const found = { ...verified, role: await roleHere(c, verified) };
  c.set(VERIFIED_AUTH, found);
  return found;
}

/**
 * Shared auth resolution for middleware functions: checks the token and puts who it
 * belongs to on the Hono context (user, userId, userRole, userEmail).
 *
 * Returns the resolved auth context on success, or a JSON Response on failure.
 * Callers should check `result instanceof Response` to distinguish the two cases.
 */
async function resolveAuthUser(c: Context, checkAccount = true): Promise<VerifiedAuth | Response> {
  const authHeader = c.req.header('Authorization');
  let found: VerifiedAuth;
  try {
    // A full verification also satisfies a caller that asked for less.
    found = checkAccount
      ? await getAuthContext(c)
      : (alreadyVerified(c, authHeader) ?? (await verifyBearer(authHeader, { checkAccount })));
  } catch (authError) {
    if (authError instanceof AuthError) {
      return c.json(
        { error: authError.message, code: authError.code },
        authError.statusCode as 401 | 403 | 503,
      );
    }
    throw authError;
  }

  // Set user context on the Hono context for downstream handlers
  c.set('user', found.user);
  c.set('userId', found.userId);
  c.set('userRole', found.role);
  c.set('userEmail', found.user.email);
  return found;
}

/**
 * Require valid authentication session
 */
export async function requireAuth(c: Context, next: Next) {
  const result = await resolveAuthUser(c);
  if (result instanceof Response) return result;

  await next();
}

/**
 * Require a valid primary Supabase session without applying the account-state
 * gate. Only challenge/status endpoints should use this so a 2FA user can
 * complete the factor that unlocks normal APIs.
 */
export async function requirePrimaryAuth(c: Context, next: Next) {
  const result = await resolveAuthUser(c, false);
  if (result instanceof Response) return result;
  await next();
}

/**
 * Require admin role, and for an admin who is not a super admin one of the modules the
 * route belongs to (`roleHere`).
 */
export async function requireAdmin(c: Context, next: Next) {
  const result = await resolveAuthUser(c);
  if (result instanceof Response) return result;

  const refusal = NO_ACCESS[result.role];
  if (refusal) return c.json(refusal, 403);
  if (!['admin', 'super_admin', 'super-admin'].includes(result.role)) {
    return c.json({ error: 'Forbidden: Admin access required', code: 'FORBIDDEN_ADMIN' }, 403);
  }

  await next();
}

/**
 * Require super-admin role
 */
export async function requireSuperAdmin(c: Context, next: Next) {
  const result = await resolveAuthUser(c);
  if (result instanceof Response) return result;

  if (result.role !== 'super_admin' && result.role !== 'super-admin') {
    return c.json(
      { error: 'Forbidden: Super Admin access required', code: 'FORBIDDEN_SUPER_ADMIN' },
      403,
    );
  }

  await next();
}

/**
 * Helper to handle errors in routes
 */
export function handleError(c: Context, error: unknown) {
  logger.error('Route error', error);

  if (error instanceof AuthError) {
    return new Response(JSON.stringify({ error: error.message, code: error.code }), {
      status: error.statusCode,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const message = error instanceof Error ? error.message : 'Internal Server Error';
  const status = (error as Error & { status?: number })?.status || 500;
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Require specific role (helper for manual checks)
 */
export function requireRole(ctx: { role: string }, allowedRoles: string[]) {
  if (!allowedRoles.includes(ctx.role)) {
    throw new AuthError(
      `Forbidden: Requires one of [${allowedRoles.join(', ')}]`,
      403,
      'FORBIDDEN',
    );
  }
}
