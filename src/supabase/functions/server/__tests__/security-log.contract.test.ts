// @vitest-environment node
/** A client's security log: who did what, for staff; what the client is given of it; and who can write it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import app from '../security.ts';
import { emailChangeKey } from '../security-shared.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  const gate = makeRoleGate(['client', 'super_admin'], 'FORBIDDEN');
  return { requireAuth: gate, requirePrimaryAuth: gate };
});
vi.mock('../repositories/admin-audit-repository.ts', () => ({ insertAuditRow: async () => {} }));
vi.mock('../rateLimiter.ts', async (original) => ({
  ...(await original<typeof import('../rateLimiter.ts')>()),
  checkRateLimit: async () => ({
    allowed: true,
    remaining: 9,
    resetAt: new Date(),
    blocked: false,
  }),
}));
vi.mock('../email-service.ts', () => ({
  sendEmail: async () => true,
  sendTwoFactorEmail: async () => true,
  createEmailTemplate: (body: string) => body,
  getFooterSettings: async () => ({}),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      admin: {
        getUserById: async (id: string) => ({
          data: { user: { id, email: `${id}@example.test`, user_metadata: {} } },
          error: null,
        }),
        updateUserById: async () => ({ data: {}, error: null }),
        signOut: async () => ({ error: null }),
      },
      signInWithPassword: async () => ({ data: {}, error: null }),
      signOut: async () => ({ error: null }),
    },
  }),
}));

const CLIENT = '5f1d3c52-6f0e-4b7a-9d55-0d3c8f0f7a11';
const COLLEAGUE = '0b9b2f0e-8a54-4a7f-8a3e-6f3b1a2c4d5e';
const REASON = 'Made-up note for the office';

type Entry = { type: string; success: boolean; by?: string; metadata?: Record<string, unknown> };
const staff = { as: 'super_admin', user: COLLEAGUE };
const client = { as: 'client', user: CLIENT };

const post = (path: string, body: object, who: typeof staff) =>
  request(app, `/${CLIENT}${path}`, { method: 'POST', body, ...who });
async function logFor(who: typeof staff): Promise<Entry[]> {
  const response = await request(app, `/${CLIENT}/activity`, who);
  expect(response.status).toBe(200);
  return (await response.json()).logs;
}
/** Who the log names for each kind of entry. */
const named = async () => Object.fromEntries((await logFor(staff)).map((e) => [e.type, e.by]));

let entries = 0;
function stored(type: string, metadata?: Record<string, unknown>) {
  const id = `log_${++entries}`;
  const timestamp = new Date(Date.UTC(2026, 0, 1, 8, entries)).toISOString();
  kvStore.set(`activity:${CLIENT}:${id}`, { id, type, timestamp, success: true, metadata });
}

beforeEach(() => {
  kvStore.clear();
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => (name === 'SUPABASE_ANON_KEY' ? 'made-up' : undefined) },
  });
  kvStore.set(`personnel:profile:${COLLEAGUE}`, { firstName: 'Made-Up', lastName: 'Colleague' });
});

describe('who did what in a client’s security log', () => {
  it('names a colleague, the client or the system, and nobody where it was not kept', async () => {
    stored('account_suspended', { adminId: COLLEAGUE, reason: REASON });
    stored('email_change_requested', { requestedByUserId: COLLEAGUE });
    stored('email_changed', { requestedByUserId: CLIENT });
    stored('login_success');
    stored('logout');
    stored('password_changed');
    expect(await named()).toEqual({
      account_suspended: 'Made-Up Colleague',
      email_change_requested: 'Made-Up Colleague',
      email_changed: 'Client',
      login_success: 'Client',
      logout: 'Client',
      password_changed: undefined,
    });

    kvStore.clear();
    stored('account_suspended', { reason: REASON, trigger: '2fa_cumulative_failures' });
    expect(await named()).toEqual({ account_suspended: 'System' });
  });

  it.each([
    ['staff', staff, 'Made-Up Colleague'],
    ['the client', client, 'Client'],
  ])('keeps who it was when %s change something', async (_who, by, name) => {
    const changes: [string, object][] = [
      ['/2fa', { enabled: true }],
      ['/2fa', { enabled: false }],
      [
        '/password',
        { currentPassword: 'x', newPassword: 'Kh1mba!Zwelithu#7', emailPassword: false },
      ],
      ['/email-change/request', { newEmail: 'new@example.test', currentPassword: 'x' }],
    ];
    for (const [path, body] of changes) {
      const response = await post(path, body, by);
      expect([path, response.status, await response.text()]).toEqual([
        path,
        200,
        expect.anything(),
      ]);
    }
    const { id: requestId } = kvStore.get(emailChangeKey(CLIENT)) as { id: string };
    expect((await post('/email-change/resend', { requestId, target: 'new' }, by)).status).toBe(200);
    const codes = { requestId, currentEmailCode: '000000', newEmailCode: '000000' };
    expect((await post('/email-change/verify', codes, by)).status).toBe(400);
    expect(await named()).toEqual({
      '2fa_enabled': name,
      '2fa_disabled': name,
      password_changed: name,
      email_change_requested: name,
      email_change_code_resent: name,
      email_change_verification_failed: name,
    });
  });
});

describe('what a client is given', () => {
  it('their log holds no note of the office and no colleague’s id', async () => {
    stored('login_success', { method: 'password' });
    stored('account_suspended', { adminId: COLLEAGUE, reason: REASON });
    const logs = await logFor(client);
    expect(logs.map(({ type, success }) => [type, success])).toEqual([
      ['account_suspended', true],
      ['login_success', true],
    ]);
    expect(JSON.stringify(logs)).not.toMatch(new RegExp(`${REASON}|${COLLEAGUE}|metadata|"by"`));
  });

  it('the note for a suspension or a closure stays with staff', async () => {
    const notes = {
      suspendedBy: COLLEAGUE,
      suspendedReason: REASON,
      closedBy: COLLEAGUE,
      closureReason: REASON,
    };
    const suspendedAt = '2026-01-04T17:00:00.000Z';
    kvStore.set(`security:${CLIENT}`, {
      suspended: true,
      suspendedAt,
      twoFactorEnabled: false,
      ...notes,
    });
    const status = async (who: typeof staff) =>
      (await (await request(app, `/${CLIENT}/status`, who)).json()).status;
    expect(await status(staff)).toMatchObject({ suspended: true, suspendedAt, ...notes });
    const own = await status(client);
    expect(own).toMatchObject({ suspended: true, suspendedAt });
    expect(Object.keys(own)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/reason|By$/i)]),
    );
  });

  it('nobody can write into the log from outside', async () => {
    for (const who of [client, staff]) {
      expect(
        (await post('/activity', { type: 'account_unsuspended', success: true }, who)).status,
      ).toBe(404);
    }
    expect(await logFor(staff)).toEqual([]);
  });
});
