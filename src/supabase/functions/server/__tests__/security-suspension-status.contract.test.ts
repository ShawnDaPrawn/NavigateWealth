// @vitest-environment node
/**
 * Suspending an account and lifting the suspension, through the route the
 * admin's Security tab calls. The account's status on the profile is what the
 * client list, the search and every mailing read (docs/GUIDELINES.md §12.3), so
 * it has to follow the flag in both directions.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { sendEmail } from '../email-service.ts';
import { loginChallenges } from '../repositories/login-challenge-repository.ts';
import app from '../security.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  const gate = makeRoleGate(['client', 'admin'], 'FORBIDDEN');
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
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      admin: {
        getUserById: async (id: string) => ({
          data: { user: { id, email: `${id}@example.org`, app_metadata: { role: 'client' } } },
          error: null,
        }),
      },
    },
  }),
}));

const CLIENT = 'client-1';
const SECURITY = `security:${CLIENT}`;
const PROFILE = `user_profile:${CLIENT}:personal_info`;

const row = (key: string) => kvStore.get(key) as Record<string, unknown>;

async function setSuspended(suspended: boolean) {
  const response = await request(app, `/${CLIENT}/suspend`, {
    method: 'POST',
    as: 'admin',
    user: 'admin-1',
    body: { suspended, reason: 'Review' },
  });
  expect(response.status).toBe(200);
}

/** One more wrong two-factor code, on an account that has already had 14. */
async function lastWrongCode() {
  kvStore.set(`2fa_failures:${CLIENT}`, { count: 14 });
  await loginChallenges.issue(CLIENT, 'session-a', '111111');
  await request(app, `/${CLIENT}/2fa/verify-code`, {
    method: 'POST',
    as: 'client',
    user: CLIENT,
    body: { code: '222222' },
  });
}

beforeEach(() => {
  kvStore.clear();
  vi.mocked(sendEmail).mockClear();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});
afterEach(() => {
  vi.useRealTimers();
});

it('gives a client back the status they had before the suspension', async () => {
  kvStore.set(PROFILE, { firstName: 'Test', accountStatus: 'submitted_for_review' });

  await setSuspended(true);
  expect(row(SECURITY).suspended).toBe(true);
  expect(row(PROFILE).accountStatus).toBe('suspended');

  await setSuspended(false);
  expect(row(SECURITY).suspended).toBe(false);
  expect(row(PROFILE)).toMatchObject({ firstName: 'Test', accountStatus: 'submitted_for_review' });
});

it('restores the status the nightly clean-up stored for an account suspended earlier', async () => {
  kvStore.set(SECURITY, { suspended: true, previousAccountStatus: 'declined' });
  kvStore.set(PROFILE, { accountStatus: 'suspended' });

  await setSuspended(false);

  expect(row(PROFILE).accountStatus).toBe('declined');
  expect(row(SECURITY)).not.toHaveProperty('previousAccountStatus');
});

it('does not approve an account that never had a status', async () => {
  kvStore.set(PROFILE, { firstName: 'Test' });

  await setSuspended(true);
  expect(row(PROFILE).accountStatus).toBe('suspended');
  await setSuspended(false);

  expect(row(PROFILE)).not.toHaveProperty('accountStatus');
});

it('leaves a closed account closed, with what reinstating it needs', async () => {
  const closed = { deleted: true, suspended: true, previousAccountStatus: 'approved' };
  kvStore.set(SECURITY, closed);
  kvStore.set(PROFILE, { accountStatus: 'closed' });

  await setSuspended(true);
  await setSuspended(false);

  expect(row(PROFILE).accountStatus).toBe('closed');
  expect(row(SECURITY)).toMatchObject({ deleted: true, previousAccountStatus: 'approved' });
});

it('suspends a staff account that has no client profile', async () => {
  await setSuspended(true);
  expect(row(SECURITY).suspended).toBe(true);
  expect(kvStore.has(PROFILE)).toBe(false);
});

it('can be lifted after the automatic suspension for wrong two-factor codes', async () => {
  kvStore.set(PROFILE, { accountStatus: 'submitted_for_review' });
  await lastWrongCode();
  expect(row(SECURITY)).toMatchObject({ suspended: true, suspendedBy: 'system' });
  expect(row(PROFILE).accountStatus).toBe('suspended');

  await setSuspended(false);
  expect(row(PROFILE).accountStatus).toBe('submitted_for_review');
});

it('puts the client into the alert emails as text, with the time in South Africa', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-01T22:30:00Z') });
  const link = '<a href="https://example.invalid">Lift the suspension</a>';
  kvStore.set(PROFILE, { firstName: link });

  await lastWrongCode();

  const sent = vi.mocked(sendEmail).mock.calls.map(([email]) => email.html);
  expect(sent).toHaveLength(2);
  for (const html of sent) {
    expect(html).not.toContain(link);
    expect(html).toContain('Lift the suspension&lt;/a&gt;');
  }
  expect(sent[1]).toContain('2026/03/02, 00:30:00');
});
