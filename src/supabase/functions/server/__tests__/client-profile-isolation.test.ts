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

vi.mock('../supabase-sdk.ts', () => ({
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
    expect(local.sync).toHaveBeenCalledExactlyOnceWith(
      'cedar',
      expect.objectContaining({
        personalInformation: { firstName: 'Updated' },
        _answersChangedAt: { firstName: expect.any(String) },
      }),
    );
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

describe('profile save integrity', () => {
  const record = key('cedar');
  const stored = () => local.rows.get(record) as Record<string, unknown>;
  const save = (data: unknown, mode: 'merge' | 'replace' = 'merge') =>
    router.request('/personal-info', {
      method: 'POST',
      body: JSON.stringify({ key: record, data, mode }),
      headers: { Authorization: 'Bearer cedar', 'Content-Type': 'application/json' },
    });

  it.each([
    { firstName: 'Kim', lastName: 'Client', email: 'kim@example.invalid' },
    {
      street: 'Lake Road',
      suburb: 'Central',
      city: 'Cape Town',
      province: 'WC',
      postalCode: '8000',
      country: 'ZA',
    },
  ])('preserves unrelated data when the portal submits several changed fields', async (patch) => {
    const existing = { ...stored(), phone: '0123456789', beneficiaries: [{ name: 'Example' }] };
    local.rows.set(record, existing);
    const res = await save({ ...patch, adviserId: 'different' });
    expect(res.status).toBe(200);
    expect(stored()).toMatchObject({
      ...patch,
      phone: existing.phone,
      beneficiaries: existing.beneficiaries,
      adviserId: 'staff',
    });
    expect(await res.json()).toMatchObject({ data: stored() });
  });

  it('keeps legacy contact details aligned without losing unrelated intake fields', async () => {
    local.rows.set(record, {
      ...stored(),
      personalInformation: {
        firstName: 'John',
        email: 'john@test.co',
        cellphone: 'old',
        passportNumber: 'retained',
      },
    });
    const res = await save({
      firstName: 'Kim',
      email: 'kim@example.invalid',
      phoneNumber: '0123456789',
    });
    expect(res.status).toBe(200);
    // The address is no contact detail of the form: it changes with a code only.
    expect(stored().personalInformation).toEqual({
      firstName: 'Kim',
      email: 'john@test.co',
      cellphone: '0123456789',
      passportNumber: 'retained',
    });
  });

  it('preserves nested intake data across the follow-up name update from the portal', async () => {
    local.rows.set(record, {
      ...stored(),
      personalInformation: {
        firstName: 'John',
        surname: 'Client',
        adviserId: 'adviser-1',
        taxNumber: 'example',
      },
    });
    expect((await save({ phoneNumber: '0123456789' })).status).toBe(200);
    const res = await save({
      firstName: 'Jane',
      lastName: 'New',
      personalInformation: { firstName: 'Jane', lastName: 'New', adviserId: 'other' },
    });
    expect(res.status).toBe(200);
    expect(stored().personalInformation).toMatchObject({
      firstName: 'Jane',
      lastName: 'New',
      surname: 'New',
      cellphone: '0123456789',
      taxNumber: 'example',
      adviserId: 'adviser-1',
    });
  });

  it('keeps the previous profile intact when writing the update fails', async () => {
    const previous = stored();
    local.set.mockRejectedValueOnce(new Error('storage unavailable'));
    const res = await save(
      { firstName: 'Kim', lastName: 'Client', email: 'kim@example.invalid' },
      'replace',
    );
    expect(res.status).toBe(500);
    expect(local.del).not.toHaveBeenCalled();
    expect(local.sync).not.toHaveBeenCalled();
    expect(stored()).toEqual(previous);
    // The browser shows this answer to the person, so it holds no internals.
    expect(await res.json()).toEqual({
      error: 'We could not save these details. Please try again in a few minutes.',
      code: 'INTERNAL_ERROR',
    });
  });

  // Staff open these addresses from the client's KYC documents, in a tab that
  // shares their session.
  it('never stores a document address that would run as code when opened', async () => {
    const kept = ['cedar/1_id.pdf', 'https://example.invalid/id.pdf'];
    const refused = ['javascript:alert(1)', ' java\nscript:alert(1)', 'data:text/html,<p>'];
    const documents = [...refused, ...kept].map((fileUrl) => ({ fileName: 'id.pdf', fileUrl }));
    expect((await save({ identityDocuments: documents })).status).toBe(200);
    const addresses = (stored().identityDocuments as typeof documents).map((doc) => doc.fileUrl);
    expect(addresses.filter(Boolean)).toEqual(kept);
  });

  it.each([[null], [[]], ['invalid']])(
    'rejects a non-object edit without writing it (%j)',
    async (data) => {
      const previous = stored();
      const res = await save(data);
      noWrites();
      expect(res.status).toBe(400);
      expect(stored()).toEqual(previous);
    },
  );
});
