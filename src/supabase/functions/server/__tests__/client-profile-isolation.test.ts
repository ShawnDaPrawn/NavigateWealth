// @vitest-environment node
// Exercise the mounted router and its real auth, account-state, role and client
// policies. Only the identity provider, decoded session facts and I/O are local.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const local = vi.hoisted(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  const rows = new Map<string, unknown>();
  return {
    rows,
    get: vi.fn(async (key: string) => structuredClone(rows.get(key))),
    set: vi.fn(async (key: string, value: unknown) => {
      rows.set(key, structuredClone(value));
    }),
    del: vi.fn(),
    sync: vi.fn(async () => ({ synced: false })),
    role: 'adviser',
    issued: 1700000000,
  };
});

vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    auth: {
      getUser: async (id: string) => ({
        data: {
          user:
            id === 'expired'
              ? null
              : {
                  id,
                  email: id + '@example.invalid',
                  app_metadata: { role: id === 'staff' ? local.role : 'client' },
                },
        },
        error: null,
      }),
    },
  }),
}));
vi.mock('../jwt-claims.ts', () => ({
  readTokenIssuedAt: () => local.issued,
  readTokenSessionId: () => 'current-device',
}));
vi.mock('../kv_store.tsx', () => ({ get: local.get, set: local.set, del: local.del }));
vi.mock('../profile-application-sync.ts', async (original) => ({
  ...(await original<typeof import('../profile-application-sync.ts')>()),
  syncProfileToApplication: local.sync,
}));
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { default: router } = await import('../client-management-profile-routes.ts');
const key = (id: string) => 'user_profile:' + id + ':personal_info';

function profile(caller: string | null, target: string, method: 'GET' | 'POST') {
  const record = key(target);
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (caller) headers.set('Authorization', 'Bearer ' + caller);
  if (method === 'GET')
    return router.request('/personal-info?key=' + encodeURIComponent(record), { headers });
  return router.request('/personal-info', {
    method,
    headers,
    body: JSON.stringify({
      key: record,
      mode: 'merge',
      data: { personalInformation: { firstName: 'Updated' } },
    }),
  });
}

function noWrites() {
  expect(local.set).not.toHaveBeenCalled();
  expect(local.del).not.toHaveBeenCalled();
  expect(local.sync).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  local.role = 'adviser';
  local.rows.clear();
  for (const id of ['cedar', 'maple']) {
    local.rows.set(key(id), {
      role: 'client',
      accountStatus: 'approved',
      personalInformation: { firstName: id },
      adviserId: id === 'cedar' ? 'staff' : 'another-adviser',
    });
  }
});

describe.each(['GET', 'POST'] as const)('%s personal info', (method) => {
  it.each([
    ['cedar', 'maple'],
    ['maple', 'cedar'],
  ])('denies %s access to %s before profile I/O', async (caller, target) => {
    const res = await profile(caller, target, method);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'FORBIDDEN_CLIENT' });
    expect(local.get).not.toHaveBeenCalledWith(key(target));
    noWrites();
  });

  it.each([
    [null, 401, 'AUTH_REQUIRED'],
    ['expired', 401, 'AUTH_INVALID'],
  ] as const)('denies the session %s', async (caller, status, code) => {
    const res = await profile(caller, 'cedar', method);
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ code });
    expect(local.get).not.toHaveBeenCalled();
    noWrites();
  });

  it.each([
    [{ suspended: true }, 403, 'ACCOUNT_SUSPENDED'],
    [
      { sessionsValidFrom: new Date((local.issued + 60) * 1000).toISOString() },
      401,
      'SESSION_REVOKED',
    ],
    [{ twoFactorEnabled: true }, 403, 'TWO_FACTOR_REQUIRED'],
  ] as const)('enforces account state %o before profile I/O', async (security, status, code) => {
    local.rows.set('security:cedar', security);
    local.rows.set('2fa_sessions:cedar', { 'other-device': new Date().toISOString() });
    const res = await profile('cedar', 'cedar', method);
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ code });
    expect(local.get).not.toHaveBeenCalledWith(key('cedar'));
    noWrites();
  });

  it('accepts the verified owner and touches only their profile', async () => {
    local.rows.set('security:cedar', { twoFactorEnabled: true });
    local.rows.set('2fa_sessions:cedar', { 'current-device': new Date().toISOString() });
    const res = await profile('cedar', 'cedar', method);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      success: true,
      data: { personalInformation: { firstName: method === 'POST' ? 'Updated' : 'cedar' } },
    });
    expect(local.get).not.toHaveBeenCalledWith(key('maple'));
    if (method === 'GET') return noWrites();
    expect(local.set).toHaveBeenCalledExactlyOnceWith(
      key('cedar'),
      expect.objectContaining({ role: 'client' }),
    );
    expect(local.sync).toHaveBeenCalledExactlyOnceWith('cedar', expect.any(Object));
  });

  it('rechecks assignment and trusted role on each request', async () => {
    expect((await profile('staff', 'maple', method)).status).toBe(403);
    noWrites();
    expect((await profile('staff', 'cedar', method)).status).toBe(200);
    vi.clearAllMocks();
    local.role = 'viewer';
    const denied = await profile('staff', 'cedar', method);
    expect(denied.status).toBe(403);
    expect(local.get).not.toHaveBeenCalledWith(key('cedar'));
    noWrites();
  });
});
