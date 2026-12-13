/**
 * security.ts — Route Contract / Characterization Tests (Phase 5)
 * ================================================================
 *
 * Purpose: lock the response CONTRACTS of the security Edge Function's routes
 * BEFORE the Phase 5 decomposition splits this 1,561-line file into sub-routers.
 * If a route's shape, status code, or auth behaviour changes during extraction,
 * these tests fail.
 *
 * Covers:
 *   GET/POST  /:userId/activity       (activity log)
 *   POST      /:userId/password       (password change)
 *   GET       /:userId/status         (security status)
 *   POST      /:userId/suspend        (admin-only suspend/unsuspend)
 *   POST      /:userId/2fa            (toggle 2FA)
 *   POST      /:userId/2fa/send-code  (send 2FA email code)
 *   POST      /:userId/2fa/verify-code (verify 2FA code)
 *   POST      /:userId/email-change/request
 *   POST      /:userId/email-change/resend
 *   POST      /:userId/email-change/verify
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/security-routes.contract.test.ts
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';

// ── Deno runtime shim ────────────────────────────────────────────────────────
let staffPolicy = '';
beforeAll(() => {
  vi.stubGlobal('Deno', {
    env: { get: (key: string) => (key === 'NW_STAFF_2FA_ROLES' ? staffPolicy : 'test-value') },
  });
});

// ── In-memory KV ─────────────────────────────────────────────────────────────
const kvStore = new Map<string, unknown>();
const clone = <T>(v: T): T => (v == null ? v : JSON.parse(JSON.stringify(v)));

vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async (key: string) => clone(kvStore.get(key) ?? null)),
  setIfFieldEquals: vi.fn(async (key: string, value: unknown, field: string, expected: string) => {
    const row = kvStore.get(key) as Record<string, unknown> | undefined;
    if (!row || row[field] !== expected) return false;
    kvStore.set(key, clone(value));
    return true;
  }),
  set: vi.fn(async (key: string, value: unknown) => {
    kvStore.set(key, clone(value));
  }),
  del: vi.fn(async (key: string) => {
    kvStore.delete(key);
  }),
  mget: vi.fn(async (keys: string[]) => keys.map((k) => clone(kvStore.get(k) ?? null))),
  mset: vi.fn(async (keys: string[], values: unknown[]) => {
    keys.forEach((k, i) => kvStore.set(k, clone(values[i])));
  }),
  mdel: vi.fn(async (keys: string[]) => {
    keys.forEach((k) => kvStore.delete(k));
  }),
  getByPrefix: vi.fn(async (prefix: string) => {
    const out: unknown[] = [];
    kvStore.forEach((v, k) => {
      if (k.startsWith(prefix)) out.push(clone(v));
    });
    return out;
  }),
  listByPrefix: vi.fn(async (prefix: string) => {
    const out: { key: string; value: unknown }[] = [];
    kvStore.forEach((v, k) => {
      if (k.startsWith(prefix)) out.push({ key: k, value: clone(v) });
    });
    return out;
  }),
}));

// ── Quiet logger ──────────────────────────────────────────────────────────────
// The audit trail's table: capture what would be written.
const auditRows = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('../repositories/admin-audit-repository.ts', () => ({
  insertAuditRow: vi.fn(async (row: Record<string, unknown>) => {
    auditRows.push(row);
  }),
}));

vi.mock('../stderr-logger.ts', () => ({
  createModuleLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    debug: vi.fn(),
  }),
}));

// ── Auth middleware ────────────────────────────────────────────────────────────
// The test userId for "self" checks is 'test-user'
const authMocks = vi.hoisted(() => ({
  requireAuth: vi.fn(async (c: any, next: any) => {
    if (!c.req.header('Authorization')) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    c.set('user', { id: 'test-user', email: 'admin@test.co' });
    c.set('userId', 'test-user');
    // Tests that need a different caller role say so on this header.
    c.set('userRole', c.req.header('x-test-role') ?? 'admin');
    await next();
  }),
}));

// ── Atomic rate limiter (Postgres RPC in production) ─────────────────────────
const limiter = vi.hoisted(() => ({
  checkRateLimit: vi.fn(async () => ({
    allowed: true,
    remaining: 9,
    resetAt: new Date(Date.now() + 60_000),
    blocked: false,
  })),
}));
vi.mock('../rateLimiter.ts', async () => {
  const actual = await vi.importActual<typeof import('../rateLimiter.ts')>('../rateLimiter.ts');
  return { ...actual, checkRateLimit: limiter.checkRateLimit };
});

vi.mock('../auth-mw.ts', () => ({
  requireAuth: authMocks.requireAuth,
  requirePrimaryAuth: authMocks.requireAuth,
}));

// ── Supabase client stub ───────────────────────────────────────────────────────
const mockSupabaseUser = {
  id: 'test-user',
  email: 'user@test.co',
};

/** Accounts other than the caller, for admin-acting-on-someone-else cases. */
const OTHER_ACCOUNTS: Record<string, { id: string; email: string }> = {
  // The owner: super-admin by the email allowlist.
  'owner-id': { id: 'owner-id', email: 'shawn@navigatewealth.co' },
  'client-id': { id: 'client-id', email: 'client@test.co' },
};

vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    auth: {
      admin: {
        getUserById: vi.fn(async (id: string) => {
          if (id === 'test-user') {
            return { data: { user: mockSupabaseUser }, error: null };
          }
          if (OTHER_ACCOUNTS[id]) {
            return { data: { user: OTHER_ACCOUNTS[id] }, error: null };
          }
          // GoTrue's shape for an unknown id: an error carrying status 404.
          return { data: { user: null }, error: { message: 'User not found', status: 404 } };
        }),
        updateUserById: vi.fn(async () => ({
          data: { user: mockSupabaseUser },
          error: null,
        })),
      },
      signInWithPassword: vi.fn(async () => ({ data: {}, error: null })),
      signOut: vi.fn(async () => ({})),
      updateUser: vi.fn(async () => ({ data: { user: mockSupabaseUser }, error: null })),
    },
    from: () => ({
      select: () => ({ like: () => ({ data: [], error: null }) }),
    }),
  }),
}));

// ── Email service stub ─────────────────────────────────────────────────────────
vi.mock('../email-service.ts', () => ({
  sendEmail: vi.fn(async () => ({ success: true })),
  sendTwoFactorEmail: vi.fn(async () => true),
  createEmailTemplate: vi.fn(() => '<html>test</html>'),
  getFooterSettings: vi.fn(async () => ({})),
}));

import securityApp from '../security.ts';

const AUTH = sessionAuth('sess-A');
const OTHER_USER_ID = 'other-user-id';

/** A bearer token carrying a GoTrue `session_id`; the auth stub never checks it. */
function sessionAuth(sessionId: string) {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return {
    Authorization: `Bearer ${b64({ alg: 'HS256' })}.${b64({ sub: 'test-user', session_id: sessionId })}.sig`,
  };
}

beforeEach(() => {
  staffPolicy = '';
  kvStore.clear();
  auditRows.length = 0;
  limiter.checkRateLimit.mockClear();
});

describe('security.ts route contracts', () => {
  it('GET / returns the service status envelope (no auth)', async () => {
    const res = await securityApp.request('/');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ service: 'security', status: 'active' });
  });

  // ── GET /:userId/activity ──────────────────────────────────────────────────
  describe('GET /:userId/activity', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/activity');
      expect(res.status).toBe(401);
    });

    it('returns 403 when acting on a different user without admin role', async () => {
      // Override mock to non-admin role for this test
      const { requireAuth } = await import('../auth-mw.ts');
      vi.mocked(requireAuth).mockImplementationOnce(async (c: any, next: any) => {
        c.set('userId', 'test-user');
        c.set('userRole', 'adviser');
        await next();
      });
      const res = await securityApp.request(`/${OTHER_USER_ID}/activity`, { headers: AUTH });
      expect(res.status).toBe(403);
    });

    it('returns 200 with { success, count, logs } when no logs exist', async () => {
      const res = await securityApp.request('/test-user/activity', { headers: AUTH });
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.success).toBe(true);
      expect(typeof body.count).toBe('number');
      expect(Array.isArray(body.logs)).toBe(true);
    });

    it('returns stored activity logs sorted by timestamp descending', async () => {
      kvStore.set('activity:test-user:log1', {
        id: 'log1',
        userId: 'test-user',
        type: 'login',
        timestamp: '2025-01-01T00:00:00.000Z',
        success: true,
      });
      kvStore.set('activity:test-user:log2', {
        id: 'log2',
        userId: 'test-user',
        type: 'logout',
        timestamp: '2025-06-01T00:00:00.000Z',
        success: true,
      });
      const res = await securityApp.request('/test-user/activity', { headers: AUTH });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { count: number; logs: Array<{ id: string }> };
      expect(body.count).toBe(2);
      expect(body.logs[0].id).toBe('log2'); // newer first
    });
  });

  // ── POST /:userId/activity ─────────────────────────────────────────────────
  describe('POST /:userId/activity', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/activity', {
        method: 'POST',
        body: JSON.stringify({ type: 'login', success: true }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 on invalid body (missing required fields)', async () => {
      const res = await securityApp.request('/test-user/activity', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'Validation failed' });
    });

    it('returns 200 and stores the activity log entry', async () => {
      const res = await securityApp.request('/test-user/activity', {
        method: 'POST',
        body: JSON.stringify({ type: 'login_success', success: true }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { success: boolean; log: Record<string, unknown> };
      expect(body.success).toBe(true);
      expect(body.log).toMatchObject({ userId: 'test-user', type: 'login_success' });
    });
  });

  // ── GET /:userId/status ────────────────────────────────────────────────────
  describe('GET /:userId/status', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/status');
      expect(res.status).toBe(401);
    });

    it('returns 200 with default status when none stored', async () => {
      const res = await securityApp.request('/test-user/status', { headers: AUTH });
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.success).toBe(true);
      expect(typeof body.status).toBe('object');
      expect(typeof (body.status as Record<string, unknown>).suspended).toBe('boolean');
      expect(typeof (body.status as Record<string, unknown>).twoFactorEnabled).toBe('boolean');
    });

    it('returns the stored status when one exists', async () => {
      kvStore.set('security:test-user', {
        suspended: true,
        twoFactorEnabled: false,
        suspendedReason: 'test',
      });
      const res = await securityApp.request('/test-user/status', { headers: AUTH });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { status: Record<string, unknown> };
      expect(body.status.suspended).toBe(true);
    });
  });

  // ── POST /:userId/suspend ──────────────────────────────────────────────────
  describe('POST /:userId/suspend', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/suspend', {
        method: 'POST',
        body: JSON.stringify({ suspended: true }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 on invalid body (missing suspended field)', async () => {
      const res = await securityApp.request('/test-user/suspend', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'Validation failed' });
    });

    it('suspends a user and returns updated status', async () => {
      const res = await securityApp.request('/test-user/suspend', {
        method: 'POST',
        body: JSON.stringify({ suspended: true, adminId: 'admin1', reason: 'Suspicious activity' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { success: boolean; status: Record<string, unknown> };
      expect(body.success).toBe(true);
      expect(body.status.suspended).toBe(true);
    });

    it('unsuspends a user and clears suspension metadata', async () => {
      kvStore.set('security:test-user', {
        suspended: true,
        twoFactorEnabled: false,
        suspendedReason: 'test',
      });
      const res = await securityApp.request('/test-user/suspend', {
        method: 'POST',
        body: JSON.stringify({ suspended: false, adminId: 'admin1' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { success: boolean; status: Record<string, unknown> };
      expect(body.success).toBe(true);
      expect(body.status.suspended).toBe(false);
    });
  });

  // ── POST /:userId/2fa ──────────────────────────────────────────────────────
  describe('POST /:userId/2fa', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/2fa', {
        method: 'POST',
        body: JSON.stringify({ enabled: true }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 on invalid body (missing enabled field)', async () => {
      const res = await securityApp.request('/test-user/2fa', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'Validation failed' });
    });

    it('enables 2FA and returns updated status', async () => {
      const res = await securityApp.request('/test-user/2fa', {
        method: 'POST',
        body: JSON.stringify({ enabled: true }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        success: boolean;
        status: { twoFactorEnabled: boolean };
      };
      expect(body.success).toBe(true);
      expect(body.status.twoFactorEnabled).toBe(true);
    });
  });

  // ── POST /:userId/2fa/send-code ────────────────────────────────────────────
  describe('POST /:userId/2fa/send-code', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/2fa/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(res.status).toBe(401);
    });

    it("refuses to send a code for someone else's account, even for an admin", async () => {
      // Self-only now: an admin could previously trigger codes into a
      // client's inbox and — through verify-code — guess at them.
      const res = await securityApp.request('/client-id/2fa/send-code', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(403);
    });

    it('never delivers to an address named in the request', async () => {
      const email = await import('../email-service.ts');
      vi.mocked(email.sendTwoFactorEmail).mockClear();
      await securityApp.request('/test-user/2fa/send-code', {
        method: 'POST',
        body: JSON.stringify({ email: 'attacker@evil.example' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      const [to] = vi.mocked(email.sendTwoFactorEmail).mock.calls[0] as [string, string];
      expect(to).toBe('user@test.co');
    });

    it('returns 200 and sends code when user exists', async () => {
      const res = await securityApp.request('/test-user/2fa/send-code', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { success: boolean };
      expect(body.success).toBe(true);
    });
  });

  // ── POST /:userId/2fa/verify-code ─────────────────────────────────────────
  describe('POST /:userId/2fa/verify-code', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: '123456' }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 on invalid body (missing code)', async () => {
      const res = await securityApp.request('/test-user/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'Validation failed' });
    });

    it('returns 400 when no code has been sent (no stored code)', async () => {
      const res = await securityApp.request('/test-user/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: '123456' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ success: false });
    });

    it('returns 200 on valid code', async () => {
      const expiresAt = new Date(Date.now() + 60000).toISOString();
      kvStore.set('2fa:test-user:code', {
        sessionId: 'sess-A',
        revision: 'r1',
        code: '654321',
        expiresAt,
        attempts: 0,
      });
      const res = await securityApp.request('/test-user/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: '654321' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { success: boolean };
      expect(body.success).toBe(true);
    });
  });

  // ── 2FA is bound to the SESSION that verified ──────────────────────────────
  describe('per-session two-factor verification', () => {
    const seedCode = () =>
      kvStore.set('2fa:test-user:code', {
        sessionId: 'sess-A',
        revision: 'r1',
        code: '654321',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        attempts: 0,
      });
    const verify = (headers: Record<string, string>, code = '654321') =>
      securityApp.request('/test-user/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code }),
        headers: { ...headers, 'Content-Type': 'application/json' },
      });

    const requestCode = (headers: Record<string, string> = AUTH) =>
      securityApp.request('/test-user/2fa/send-code', { method: 'POST', body: '{}', headers });

    it('binds issuance as well as verification to the requesting session', async () => {
      expect((await requestCode()).status).toBe(200);
      const { code } = kvStore.get('2fa:test-user:code') as { code: string };
      expect((await verify(sessionAuth('sess-B'), code)).status).toBe(400);
      expect(kvStore.has('2fa_sessions:test-user')).toBe(false);
      expect((await verify(AUTH, code)).status).toBe(200);
      expect(kvStore.get('2fa:test-user:code')).toEqual({ consumed: true });
      expect((await verify(AUTH, code)).status).toBe(400);
    });

    it('only one concurrent verification can consume a challenge', async () => {
      seedCode();
      const results = await Promise.all([verify(AUTH), verify(AUTH)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    });

    it('does not let a stale failure or expiry clobber a resend', async () => {
      const { loginChallenges } = await import('../repositories/login-challenge-repository.ts');
      const old = await loginChallenges.issue('test-user', 'sess-A', '111111');
      const fresh = await loginChallenges.issue('test-user', 'sess-A', '222222');
      expect(await loginChallenges.failedAttempt('test-user', old)).toBeNull();
      expect(await loginChallenges.consume('test-user', old)).toBe(false);
      expect(await loginChallenges.current('test-user', 'sess-A')).toEqual(fresh);
    });

    it('never issues or accepts codes without a session id', async () => {
      const headers = { Authorization: 'Bearer sessionless' };
      expect((await requestCode(headers)).status).toBe(401);
      seedCode();
      expect((await verify(headers)).status).toBe(401);
      expect(kvStore.has('2fa_sessions:test-user')).toBe(false);
    });

    it('does not report failed delivery as a sent code or retain its secret', async () => {
      const { sendTwoFactorEmail } = await import('../email-service.ts');
      vi.mocked(sendTwoFactorEmail).mockResolvedValueOnce(false);
      expect((await requestCode()).status).toBe(503);
      expect(kvStore.get('2fa:test-user:code')).toEqual({ consumed: true });
    });

    it.each(['deleted', 'suspended'])(
      'blocks sending and verification for a %s account',
      async (flag) => {
        kvStore.set('security:test-user', { [flag]: true });
        expect((await requestCode()).status).toBe(403);
        seedCode();
        expect((await verify(AUTH)).status).toBe(403);
      },
    );

    it.each([
      'super_admin',
      'super-admin',
      'admin',
      'adviser',
      'compliance',
      'paraplanner',
      'viewer',
    ])('recognises trusted staff role %s with the all-staff policy', async (role) => {
      staffPolicy = 'all';
      const res = await securityApp.request('/test-user/status', {
        headers: { ...AUTH, 'x-test-role': role },
      });
      expect(await res.json()).toMatchObject({
        status: { twoFactorEnabled: true, twoFactorRequiredByRole: true },
      });
    });

    it('never applies the staff policy to a client or ignores a personal opt-in', async () => {
      staffPolicy = 'all,client';
      const headers = { ...AUTH, 'x-test-role': 'client' };
      const status = () => securityApp.request('/test-user/status', { headers });
      expect(await (await status()).json()).toMatchObject({
        status: { twoFactorEnabled: false, twoFactorRequiredByRole: false },
      });
      kvStore.set('security:test-user', { twoFactorEnabled: true });
      expect(await (await status()).json()).toMatchObject({
        status: { twoFactorEnabled: true, twoFactorRequiredByRole: false },
      });
    });

    it('does not let another administrator disable the mandatory factor for a staff target', async () => {
      staffPolicy = 'super_admin';
      const res = await securityApp.request('/owner-id/2fa', {
        method: 'POST',
        headers: { ...AUTH, 'x-test-role': 'super_admin' },
        body: JSON.stringify({ enabled: false }),
      });
      expect(res.status).toBe(403);
      expect(kvStore.has('security:owner-id')).toBe(false);
    });

    it('reports an effective staff requirement without changing the account setting', async () => {
      staffPolicy = 'admin,adviser';
      const status = await securityApp.request('/test-user/status', { headers: AUTH });
      expect(await status.json()).toMatchObject({
        status: {
          twoFactorEnabled: true,
          twoFactorRequiredByRole: true,
          sessionTwoFactorVerified: false,
        },
      });
      const disable = await securityApp.request('/test-user/2fa', {
        method: 'POST',
        headers: AUTH,
        body: JSON.stringify({ enabled: false }),
      });
      expect(disable.status).toBe(403);
      expect(kvStore.has('security:test-user')).toBe(false);
      const client = await securityApp.request('/client-id/status', { headers: AUTH });
      expect(await client.json()).toMatchObject({
        status: { twoFactorEnabled: false, twoFactorRequiredByRole: false },
      });
    });

    it('unlocks the verifying session — and only that one', async () => {
      seedCode();
      const res = await verify(sessionAuth('sess-A'));
      expect(res.status).toBe(200);
      const sessions = kvStore.get('2fa_sessions:test-user') as Record<string, string>;
      expect(Object.keys(sessions)).toEqual(['sess-A']);
    });

    it('reports the session state on /status for the session that asks', async () => {
      seedCode();
      await verify(sessionAuth('sess-A'));
      kvStore.set('security:test-user', { suspended: false, twoFactorEnabled: true });

      const same = await securityApp.request('/test-user/status', {
        headers: sessionAuth('sess-A'),
      });
      expect(((await same.json()) as any).status.sessionTwoFactorVerified).toBe(true);

      // A second sign-in — e.g. an attacker with the password — is not
      // verified by the first one's code.
      const other = await securityApp.request('/test-user/status', {
        headers: sessionAuth('sess-B'),
      });
      expect(((await other.json()) as any).status.sessionTwoFactorVerified).toBe(false);
    });

    it("refuses to verify a code for someone else's account", async () => {
      kvStore.set('2fa:client-id:code', {
        code: '654321',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        attempts: 0,
      });
      const res = await securityApp.request('/client-id/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: '654321' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(403);
      expect(kvStore.has('2fa_sessions:client-id')).toBe(false);
    });

    it('stops guessing at the atomic limit before touching the stored code', async () => {
      // The per-code and cumulative counters are read-modify-write and could
      // be raced by concurrent requests; the Postgres limiter cannot.
      seedCode();
      limiter.checkRateLimit.mockResolvedValueOnce({
        allowed: false,
        remaining: 0,
        resetAt: new Date(Date.now() + 60_000),
        blocked: true,
      });
      const res = await verify(sessionAuth('sess-A'));
      expect(res.status).toBe(429);
      expect((kvStore.get('2fa:test-user:code') as { attempts: number }).attempts).toBe(0);
      expect(kvStore.has('2fa_sessions:test-user')).toBe(false);
    });

    it('forgets verified sessions and tells the holder when 2FA is switched off', async () => {
      const email = await import('../email-service.ts');
      vi.mocked(email.sendEmail).mockClear();
      kvStore.set('security:test-user', { suspended: false, twoFactorEnabled: true });
      kvStore.set('2fa_sessions:test-user', { 'sess-A': new Date().toISOString() });

      const res = await securityApp.request('/test-user/2fa', {
        method: 'POST',
        body: JSON.stringify({ enabled: false }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(200);
      expect(kvStore.has('2fa_sessions:test-user')).toBe(false);
      expect(vi.mocked(email.sendEmail)).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'user@test.co' }),
      );
    });
  });

  // ── An admin is not a super-admin ─────────────────────────────────────────
  describe('admin actions on a super-admin account', () => {
    const post = (path: string, body: unknown, role = 'admin') =>
      securityApp.request(path, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { ...AUTH, 'x-test-role': role, 'Content-Type': 'application/json' },
      });

    it.each([
      ['reset the password', '/owner-id/password', { newPassword: 'Kh1mba!Zwelithu#7' }],
      ['switch off 2FA', '/owner-id/2fa', { enabled: false }],
      ['suspend the account', '/owner-id/suspend', { suspended: true }],
      [
        'move the sign-in email',
        '/owner-id/email-change/request',
        { newEmail: 'evil@example.com' },
      ],
    ])('a plain admin cannot %s', async (_label, path, body) => {
      // Any one of these was a takeover of the owner by any admin: an admin
      // reset needs no current password, and an admin email change skips the
      // current-address code.
      const res = await post(path, body);
      expect(res.status).toBe(403);
      expect(((await res.json()) as { code?: string }).code).toBe('FORBIDDEN_SUPER_ADMIN_TARGET');
      expect(kvStore.has('security:owner-id')).toBe(false);
    });

    it('a super-admin still can', async () => {
      const res = await post('/owner-id/suspend', { suspended: false }, 'super_admin');
      expect(res.status).toBe(200);
    });

    it('a plain admin can still reset a client, and the reset is audited and announced', async () => {
      const email = await import('../email-service.ts');
      vi.mocked(email.sendEmail).mockClear();
      const res = await post('/client-id/password', {
        // The schema requires the field; an admin reset never checks it.
        currentPassword: 'not-checked-on-admin-reset',
        newPassword: 'Kh1mba!Zwelithu#7',
        emailPassword: false,
      });
      expect(res.status).toBe(200);
      // Told even though the admin chose not to email a reset link.
      expect(vi.mocked(email.sendEmail)).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'client@test.co' }),
      );
      expect(auditRows.at(-1)).toMatchObject({
        action: 'password_reset_by_admin',
        entity_id: 'client-id',
      });
    });
  });

  // ── 2FA code generation & comparison: security properties ─────────────────
  //
  // These assert HOW the login code is made and checked, not just that the
  // route answers 200. The code emailed here is the second factor on a
  // portal holding client financial records, and it was previously derived
  // from `Math.random()` — a non-cryptographic PRNG whose internal state is
  // recoverable from a few observed outputs, after which every later code is
  // predictable (CWE-338). The e-sign OTP path had used the CSPRNG helper
  // since crypto-utils.ts was written; this login path was the last holdout.
  describe('2FA code security properties', () => {
    it('never derives the code from Math.random()', async () => {
      // The regression test proper, and deterministic: pin Math.random() to a
      // fixed value and check the code is NOT the one the old expression
      // produced from it. `Math.floor(100000 + 0.5 * 900000)` is 550000, so a
      // reintroduced `Math.random()` generator fails here rather than shipping.
      //
      // Spying rather than asserting "not called" on purpose — Math.random()
      // is still used legitimately in this route for cosmetic activity-log
      // ids, so the claim has to be about the code itself.
      const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);

      const res = await securityApp.request('/test-user/2fa/send-code', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(200);

      const stored = kvStore.get('2fa:test-user:code') as { code: string } | undefined;
      expect(stored?.code).toBeDefined();
      expect(stored!.code).not.toBe('550000');
      expect(stored!.code).toMatch(/^[0-9]{6}$/);

      rand.mockRestore();
    });

    it('draws the code from the CSPRNG', async () => {
      const getRandomValues = vi.spyOn(globalThis.crypto, 'getRandomValues');

      const res = await securityApp.request('/test-user/2fa/send-code', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });

      expect(res.status).toBe(200);
      expect(getRandomValues).toHaveBeenCalled();
      getRandomValues.mockRestore();
    });

    it('stores a 6-digit numeric code', async () => {
      await securityApp.request('/test-user/2fa/send-code', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });

      const stored = kvStore.get('2fa:test-user:code') as { code: string };
      expect(stored.code).toMatch(/^[0-9]{6}$/);
    });

    it('does not repeat a code across sends', async () => {
      // Not a randomness proof — a cheap smoke check that the generator is
      // actually drawing each time rather than returning a constant.
      const seen = new Set<string>();
      for (let i = 0; i < 12; i++) {
        kvStore.clear();
        await securityApp.request('/test-user/2fa/send-code', {
          method: 'POST',
          body: JSON.stringify({}),
          headers: { ...AUTH, 'Content-Type': 'application/json' },
        });
        seen.add((kvStore.get('2fa:test-user:code') as { code: string }).code);
      }
      expect(seen.size).toBeGreaterThan(1);
    });

    it('rejects a wrong code of the same length and counts the attempt', async () => {
      kvStore.set('2fa:test-user:code', {
        sessionId: 'sess-A',
        revision: 'r1',
        code: '654321',
        expiresAt: new Date(Date.now() + 60000).toISOString(),
        attempts: 0,
      });

      const res = await securityApp.request('/test-user/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: '654322' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ success: false });
      expect((kvStore.get('2fa:test-user:code') as { attempts: number }).attempts).toBe(1);
    });

    it('rejects a code that shares a prefix with the real one', async () => {
      // The shape a timing oracle would be walked through, digit by digit.
      // `constantTimeEqual` compares every character regardless.
      kvStore.set('2fa:test-user:code', {
        sessionId: 'sess-A',
        revision: 'r1',
        code: '654321',
        expiresAt: new Date(Date.now() + 60000).toISOString(),
        attempts: 0,
      });

      const res = await securityApp.request('/test-user/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: '654399' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });

      expect(res.status).toBe(400);
    });

    it('rejects a wrong-length code without throwing', async () => {
      // constantTimeEqual returns false on a length mismatch rather than
      // indexing past the end of the shorter string.
      kvStore.set('2fa:test-user:code', {
        sessionId: 'sess-A',
        revision: 'r1',
        code: '654321',
        expiresAt: new Date(Date.now() + 60000).toISOString(),
        attempts: 0,
      });

      const res = await securityApp.request('/test-user/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: '6543' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });

      expect(res.status).toBe(400);
    });

    it('still accepts the correct code', async () => {
      // The constant-time comparison must not break the happy path.
      kvStore.set('2fa:test-user:code', {
        sessionId: 'sess-A',
        revision: 'r1',
        code: '654321',
        expiresAt: new Date(Date.now() + 60000).toISOString(),
        attempts: 0,
      });

      const res = await securityApp.request('/test-user/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: '654321' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ success: true });
    });

    it('accepts a generated code end-to-end', async () => {
      // Generation and verification agree: send, read what was stored, verify.
      await securityApp.request('/test-user/2fa/send-code', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      const { code } = kvStore.get('2fa:test-user:code') as { code: string };

      const res = await securityApp.request('/test-user/2fa/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ success: true });
    });
  });

  // ── POST /:userId/email-change/request ────────────────────────────────────
  describe('POST /:userId/email-change/request', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/email-change/request', {
        method: 'POST',
        body: JSON.stringify({ newEmail: 'new@test.co' }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 on invalid body (missing newEmail)', async () => {
      const res = await securityApp.request('/test-user/email-change/request', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'Validation failed' });
    });

    it('returns 200 with email change summary on valid request', async () => {
      const res = await securityApp.request('/test-user/email-change/request', {
        method: 'POST',
        body: JSON.stringify({ newEmail: 'new@test.co', currentPassword: 'test-password' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        success: boolean;
        pendingEmailChange: Record<string, unknown>;
      };
      expect(body.success).toBe(true);
      expect(body.pendingEmailChange).toMatchObject({ newEmail: 'new@test.co' });
    });
  });

  // ── POST /:userId/email-change/resend ─────────────────────────────────────
  describe('POST /:userId/email-change/resend', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/email-change/resend', {
        method: 'POST',
        body: JSON.stringify({ target: 'new_email' }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 when no pending request exists', async () => {
      const res = await securityApp.request('/test-user/email-change/resend', {
        method: 'POST',
        body: JSON.stringify({ target: 'new_email' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ success: false });
    });
  });

  // ── POST /:userId/email-change/verify ─────────────────────────────────────
  describe('POST /:userId/email-change/verify', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/email-change/verify', {
        method: 'POST',
        body: JSON.stringify({ code: '123456', target: 'new_email' }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 on invalid body', async () => {
      const res = await securityApp.request('/test-user/email-change/verify', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(400);
    });

    it('returns 400 when no pending email change exists', async () => {
      const res = await securityApp.request('/test-user/email-change/verify', {
        method: 'POST',
        body: JSON.stringify({ code: '123456', target: 'new_email' }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ success: false });
    });
  });

  // ── POST /:userId/password ─────────────────────────────────────────────────
  describe('POST /:userId/password', () => {
    it('returns 401 without Authorization header', async () => {
      const res = await securityApp.request('/test-user/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: 'old', newPassword: 'New1234!' }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 on invalid body (missing required fields)', async () => {
      const res = await securityApp.request('/test-user/password', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'Validation failed' });
    });

    it('returns 200 when password change succeeds (mocked Supabase)', async () => {
      const res = await securityApp.request('/test-user/password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: 'OldPass1!',
          newPassword: 'NewPass2@',
          emailPassword: false,
        }),
        headers: { ...AUTH, 'Content-Type': 'application/json' },
      });
      // Supabase signInWithPassword and updateUserById are mocked to succeed
      expect(res.status).toBe(200);
      const body = (await res.json()) as { success: boolean };
      expect(body.success).toBe(true);
    });
  });
});
