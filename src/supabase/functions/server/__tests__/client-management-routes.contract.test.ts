import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import app from '../client-management-routes.ts';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => 'test' } }));
afterAll(() => {
  vi.unstubAllGlobals();
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'FORBIDDEN',
  ),
  // Who may do what on whose account: account-of-another.contract.test.ts.
  callerMay: () => true,
}));
vi.mock('../cron-auth.ts', async () => ({
  requireCronAuth: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['cron'],
    'FORBIDDEN',
  ),
}));
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));

const io = vi.hoisted(() => ({
  users: vi.fn(),
  lookup: vi.fn(),
  update: vi.fn(),
  deliveries: vi.fn(),
  audit: vi.fn(async () => {}),
  snapshot: vi.fn(async () => {}),
  subscribe: vi.fn(),
  remove: vi.fn(),
  cleanup: vi.fn(),
  lastRun: vi.fn(),
  sweep: vi.fn(),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ auth: { admin: { getUserById: io.lookup, updateUserById: io.update } } }),
}));
vi.mock('../auth-admin-list-users.ts', () => ({ listAllAuthUsers: io.users }));
vi.mock('../email-delivery-log.ts', () => ({
  listDeliveriesForClient: io.deliveries,
  EMAIL_PREVIEW_LENGTH: 10,
}));
vi.mock('../newsletter-service.ts', () => ({
  autoSubscribeClient: io.subscribe,
  removeSubscriberByEmail: io.remove,
}));
vi.mock('../communication-repo.ts', () => ({
  fetchMatcherClients: async () => [],
  recalculateAllGroupMemberships: vi.fn(),
}));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: io.audit } }));
vi.mock('../net-worth-snapshot-service.ts', () => ({
  NetWorthSnapshotService: class {
    autoSnapshotFromKV = io.snapshot;
  },
}));
vi.mock('../client-cleanup-service.ts', () => ({
  runClientCleanup: io.cleanup,
  getLastClientCleanupRun: io.lastRun,
}));
vi.mock('../client-retention-service.ts', () => ({ runClientRetentionSweep: io.sweep }));

const id = '10000000-0000-4000-8000-000000000001';
const path = '/' + id;
const profile = 'user_profile:' + id + ':personal_info';
const security = 'security:' + id;
const email = 'sam@example.org';
const user = { id, email, user_metadata: { role: 'client', applicationStatus: 'approved' } };
const reason = 'Account review requested';
const act = (action: string, body?: object, status = 200) =>
  call('POST', path + '/' + action, body, status);

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  io.lookup.mockResolvedValue({ data: { user } });
});

async function call(method: string, path: string, body?: unknown, status = 200) {
  const res = await request(app, path, { method, body, user: 'operator' });
  const data = await res.json();
  expect(res.status, JSON.stringify(data)).toBe(status);
  return data;
}

describe('client account lifecycle', () => {
  it('rejects non-admin and invalid suspension attempts before writing', async () => {
    const url = path + '/suspend';
    expect(
      (await request(app, url, { method: 'POST', as: 'client', body: { reason } })).status,
    ).toBe(403);
    await act('suspend', { reason: 'short' }, 400);
    await act('close', {}, 400);
    expect(kvStore.size).toBe(0);
    expect(io.audit).not.toHaveBeenCalled();
  });

  it('preserves an existing suspension on reinstatement and only audits completed transitions', async () => {
    kvStore.set(profile, {
      accountStatus: 'approved',
      personalInformation: { email, firstName: 'Sam', lastName: 'Lee' },
    });
    await act('suspend', { reason: '<b>' + reason + '</b>' });
    expect((await call('GET', path + '/security')).security).toMatchObject({
      suspended: true,
      suspensionReason: reason,
      suspendedBy: 'operator',
    });
    await act('close', { reason });
    await act('close', { reason }, 400);
    expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'closed' });
    expect(io.remove).toHaveBeenCalledWith(email);
    await act('reinstate', { note: 'Reopened' });
    await act('reinstate', {}, 400);
    expect(kvStore.get(security)).toMatchObject({
      deleted: false,
      suspended: true,
      reinstatementNote: 'Reopened',
    });
    expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'suspended' });
    await act('unsuspend');
    expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'approved' });
    expect(kvStore.get(security)).not.toHaveProperty('reason');
    expect(io.audit).toHaveBeenCalledTimes(4);
    expect(io.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'operator',
        action: 'client_account_closed',
        entityId: id,
      }),
    );
  });

  it('ends the newsletter for an address once nobody with an open account uses it', async () => {
    const parent = 'user_profile:parent:personal_info';
    kvStore.set(profile, { email, accountStatus: 'approved' });
    kvStore.set(parent, { email: 'Sam@Example.org', accountStatus: 'approved' });
    await act('close', { reason });
    await vi.waitFor(() => expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'closed' }));
    await new Promise((resolve) => setTimeout(resolve));
    expect(io.remove).not.toHaveBeenCalled();

    await act('reinstate');
    kvStore.set(parent, { email, accountStatus: 'closed' });
    await act('close', { reason });
    await vi.waitFor(() => expect(io.remove).toHaveBeenCalledWith(email));
  });

  it.each([
    { email, firstName: 'Sam', surname: 'Lee' },
    { contactDetails: { email }, firstName: 'Sam', lastName: 'Lee' },
  ])('restores the previous status and newsletter contact for %j', async (contact) => {
    kvStore.set(profile, { ...contact, accountStatus: 'pending' });
    await act('close', { reason });
    await act('reinstate');
    expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'pending' });
    expect(kvStore.get(security)).toMatchObject({ deleted: false, suspended: false });
    expect(io.subscribe).toHaveBeenCalledWith(email, 'Sam', 'Lee');
  });

  it('soft deletes only this client and deprecates their active applications', async () => {
    kvStore.set(profile, { accountStatus: 'active', email });
    kvStore.set('application:a', { id: 'a', user_id: id });
    kvStore.set('application:b', { id: 'b', user_id: 'other' });
    kvStore.set('application:c', { id: 'c', user_id: id, deprecated: true });
    io.remove.mockRejectedValueOnce(new Error('offline'));
    await call('DELETE', path);
    expect(kvStore.get('application:a')).toMatchObject({ deprecated: true });
    expect(kvStore.get('application:b')).not.toHaveProperty('deprecated');
    expect(kvStore.get('application:c')).not.toHaveProperty('deprecated_at');
    expect(kvStore.get(security)).toMatchObject({
      deleted: true,
      suspended: true,
      previousAccountStatus: 'active',
    });
    expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'closed' });
  });

  it('keeps security available when no profile exists', async () => {
    expect((await call('GET', path + '/security')).security).toEqual({
      suspended: false,
      twoFactorEnabled: false,
    });
    await act('suspend', { reason });
    await act('unsuspend');
    await act('close', { reason });
    await act('reinstate');
    expect(kvStore.get(security)).toMatchObject({ deleted: false, suspended: false });
    expect(kvStore.has(profile)).toBe(false);
    expect(io.subscribe).not.toHaveBeenCalled();
  });
});

describe('client records', () => {
  it('filters before pagination and validates page limits', async () => {
    io.users.mockResolvedValue([user, { ...user, id: 'second' }, { id: 'pending' }]);
    const filters = '/?status=approved&accountType=personal&search=SAM&offset=1&limit=1';
    expect(await call('GET', filters)).toMatchObject({
      clients: [{ id: 'second' }],
      total: 2,
      page: 2,
      totalPages: 2,
    });
    expect(await call('GET', '/')).toMatchObject({ total: 3, page: 1, perPage: 50 });
    await call('GET', '/?limit=101', undefined, 400);
  });

  it('validates identity and employment data and stores normalised income', async () => {
    const url = path + '/profile';
    const names = { firstName: 'Sam', lastName: 'Lee' };
    expect(await call('GET', url)).toEqual({ profile: null });
    await call('PUT', url, { personalInformation: names }, 400);
    await call('PUT', url, { employmentInformation: { status: 'employed' } }, 400);
    expect(io.snapshot).not.toHaveBeenCalled();
    const employmentInformation = {
      status: 'self_employed',
      occupation: 'Writer',
      monthlyIncome: '24000',
    };
    const personalInformation = { ...names, passportNumber: 'TEST-1' };
    await call('PUT', url, { personalInformation, employmentInformation });
    expect(kvStore.get(profile)).toMatchObject({
      personalInformation,
      employmentInformation: { monthlyIncome: 24000 },
    });
    expect(io.snapshot).toHaveBeenCalledWith(id, 'profile-save');
    await call('PUT', url, { employmentInformation: { status: 'retired' } });
    expect((await call('GET', url)).profile.personalInformation).toEqual(personalInformation);
  });

  it('updates client identity and returns only the requested documents', async () => {
    await call('PUT', path, { lastName: 'Smith' });
    expect((await call('GET', path)).client.lastName).toBe('Smith');
    expect(io.update).toHaveBeenCalledWith(id, {
      user_metadata: expect.objectContaining({ surname: 'Smith' }),
    });
    io.lookup.mockResolvedValueOnce({ data: { user: null } });
    await call('GET', path, undefined, 404);
    kvStore.set('document:' + id + ':a', { id: 'a' });
    kvStore.set('document:other:b', { id: 'b' });
    expect((await call('GET', path + '/documents')).documents).toEqual([{ id: 'a' }]);
  });

  it('merges delivery history by date and excludes duplicate campaign records', async () => {
    const url = path + '/communication';
    const log = { id: 'manual', created_at: '2025-01-01' };
    kvStore.set('communication_log:' + id + ':a', log);
    io.deliveries.mockResolvedValueOnce([
      { id: 'x', kind: 'campaign' },
      { id: 'y', kind: 'password_reset', createdAt: '2026-01-01', status: 'sent' },
      { id: 'z', kind: 'newsletter', status: 'failed', error: 'offline', preview: 'long preview' },
    ]);
    expect((await call('GET', url)).communications).toMatchObject([
      { id: 'delivery:y', sent_via_email: true, preview_withheld: true },
      log,
      { id: 'delivery:z', email_error: 'offline', preview_truncated: true },
    ]);
    io.deliveries.mockRejectedValueOnce(new Error('unavailable'));
    expect((await call('GET', url)).communications).toEqual([log]);
  });
});

it('separates retention assessment from explicit purge confirmation', async () => {
  io.sweep.mockResolvedValue({ eligible: [], blocked: [id], erased: [] });
  await call('POST', '/retention/purge', {}, 400);
  expect(io.sweep).not.toHaveBeenCalled();
  expect((await call('GET', '/retention/assess')).blocked).toEqual([id]);
  expect(io.sweep).toHaveBeenLastCalledWith();
  await call('POST', '/retention/purge', { confirm: 'erase' });
  expect(io.sweep).toHaveBeenLastCalledWith({ apply: true });
});

it('distinguishes manual previews from scheduled cleanup and checks the last run date', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-01-01T09:00:00Z'));
  try {
    io.lastRun
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ timestamp: '2026-01-01T00:00:00Z' });
    expect((await call('GET', '/cron/status')).alreadyRanToday).toBe(false);
    expect((await call('GET', '/cron/status')).alreadyRanToday).toBe(true);
    io.cleanup.mockResolvedValue({ orphanedProfilesClosed: 1 });
    await call('POST', '/maintenance/cleanup', { dryRun: true });
    const live = await call('POST', '/cron/cleanup');
    expect(live).toMatchObject({ dryRun: false, orphanedProfilesClosed: 1 });
    expect(io.cleanup.mock.calls).toEqual([[true], [false]]);
  } finally {
    vi.useRealTimers();
  }
});
