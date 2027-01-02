// @vitest-environment node
/**
 * The second sign-in step that a role must have (`NW_STAFF_2FA_ROLES`), as the
 * security routes report it and hold on to it.
 *
 * What counts is the role of the account. On a route that none of their modules
 * opens, `auth-mw.ts` gives a colleague the role `without-module`, and that must
 * not let them switch their own step off.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import app from '../security.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  const gate = async (c: any, next: any) => {
    const role = c.req.header('x-test-role');
    const signedIn = makeRoleGate([role], 'FORBIDDEN', role);
    return await signedIn(c, async () => {
      c.set('user', { ...c.get('user'), app_metadata: { role } });
      c.set('userRole', c.req.header('x-test-seen-as') ?? role);
      await next();
    });
  };
  return { requireAuth: gate, requirePrimaryAuth: gate, callerMay: () => true };
});
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
vi.mock('../rateLimiter.ts', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true })) }));
vi.mock('../jwt-claims.ts', () => ({ readTokenSessionId: () => 'session-a' }));
vi.mock('../email-service.ts', () => ({
  sendEmail: vi.fn(async () => true),
  sendTwoFactorEmail: vi.fn(async () => true),
  createEmailTemplate: vi.fn((body: string) => body),
  getFooterSettings: vi.fn(async () => ({})),
}));
/** The role of each account that is not the caller's. */
const OTHERS: Record<string, string> = { 'owner-id': 'super_admin', 'client-id': 'client' };
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      admin: {
        getUserById: async (id: string) => ({
          data: { user: { id, email: `${id}@test.co`, app_metadata: { role: OTHERS[id] } } },
          error: null,
        }),
      },
    },
  }),
}));

let staffPolicy = '';

/** The caller is `test-user`; `seenAs` is their role on this route. */
const caller = (role: string, seenAs = role) => ({
  Authorization: 'Bearer token',
  'Content-Type': 'application/json',
  'x-test-role': role,
  'x-test-seen-as': seenAs,
});
const statusOf = async (id: string, headers: Record<string, string>) =>
  await (await app.request(`/${id}/status`, { headers })).json();
const switchOff = (id: string, headers: Record<string, string>) =>
  app.request(`/${id}/2fa`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ enabled: false }),
  });

beforeEach(() => {
  staffPolicy = '';
  kvStore.clear();
  vi.stubGlobal('Deno', {
    env: { get: (key: string) => (key === 'NW_STAFF_2FA_ROLES' ? staffPolicy : 'test-value') },
  });
});

describe('the second step that a role must have', () => {
  it.each([
    'super_admin',
    'super-admin',
    'admin',
    'adviser',
    'compliance',
    'paraplanner',
    'viewer',
  ])('counts %s as staff when the policy names everybody', async (role) => {
    staffPolicy = 'all';
    expect(await statusOf('test-user', caller(role))).toMatchObject({
      status: { twoFactorEnabled: true, twoFactorRequiredByRole: true },
    });
  });

  it('is never asked of a client, and leaves a client’s own choice alone', async () => {
    staffPolicy = 'all,client';
    expect(await statusOf('test-user', caller('client'))).toMatchObject({
      status: { twoFactorEnabled: false, twoFactorRequiredByRole: false },
    });
    kvStore.set('security:test-user', { twoFactorEnabled: true });
    expect(await statusOf('test-user', caller('client'))).toMatchObject({
      status: { twoFactorEnabled: true, twoFactorRequiredByRole: false },
    });
  });

  it('cannot be switched off for a colleague by another administrator', async () => {
    staffPolicy = 'super_admin';
    expect((await switchOff('owner-id', caller('super_admin'))).status).toBe(403);
    expect(kvStore.has('security:owner-id')).toBe(false);
  });

  it.each(['admin', 'without-module'])(
    'is reported and kept for a colleague who is “%s” on this route',
    async (seenAs) => {
      staffPolicy = 'admin,adviser';
      const headers = caller('admin', seenAs);
      expect(await statusOf('test-user', headers)).toMatchObject({
        status: {
          twoFactorEnabled: true,
          twoFactorRequiredByRole: true,
          sessionTwoFactorVerified: false,
        },
      });
      expect((await switchOff('test-user', headers)).status).toBe(403);
      // The account's own setting is not written.
      expect(kvStore.has('security:test-user')).toBe(false);
    },
  );

  it('says nothing about a client whom staff look at', async () => {
    staffPolicy = 'admin,adviser';
    expect(await statusOf('client-id', caller('admin'))).toMatchObject({
      status: { twoFactorEnabled: false, twoFactorRequiredByRole: false },
    });
  });
});
