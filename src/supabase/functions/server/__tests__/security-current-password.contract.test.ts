// @vitest-environment node
/**
 * Confirming the current password, before an email change or a new password,
 * and what an administrator is told after resetting somebody's password.
 *
 * The check signs in at GoTrue to see whether the password is right. The
 * stand-in below keeps GoTrue's list of sessions, so these tests see what the
 * check does to the ones the person already has.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore, request, DEFAULT_TEST_USER as owner } from './helpers/contract-harness.ts';
import { AdminAuditService } from '../admin-audit-service.ts';
import { createEmailTemplate, sendEmail } from '../email-service.ts';
import app from '../security.ts';

const PASSWORD = 'Invented-Pass-1';

const gotrue = vi.hoisted(() => ({
  sessions: new Set<string>(),
  signInError: null as { message: string; status?: number } | null,
  lookupError: null as { message: string; status?: number } | null,
  recoveryLink: vi.fn(),
}));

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
vi.mock('../rateLimiter.ts', () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
vi.mock('../email-service.ts', () => ({
  sendEmail: vi.fn(async () => true),
  createEmailTemplate: vi.fn(() => ''),
  getFooterSettings: vi.fn(async () => ({})),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      admin: {
        getUserById: async (id: string) => ({
          data: { user: gotrue.lookupError ? null : { id, email: 'first@example.org' } },
          error: gotrue.lookupError,
        }),
        updateUserById: async () => ({ data: {}, error: null }),
        generateLink: gotrue.recoveryLink,
        // Called with the caller's own token and `others` once a password changed.
        signOut: async (_token: string, scope: string) => {
          if (scope === 'others') gotrue.sessions.delete('phone');
          return { error: null };
        },
      },
      signInWithPassword: async ({ password }: { password: string }) => {
        if (gotrue.signInError) return { data: {}, error: gotrue.signInError };
        if (password !== PASSWORD) {
          return { data: {}, error: { message: 'Invalid login credentials', status: 400 } };
        }
        gotrue.sessions.add('password-check');
        return { data: {}, error: null };
      },
      // The SDK's default scope is `global`: every session the user has.
      signOut: async ({ scope = 'global' }: { scope?: string } = {}) => {
        if (scope === 'global') gotrue.sessions.clear();
        else gotrue.sessions.delete('password-check');
        return { error: null };
      },
    },
  }),
}));

const post = (path: string, body: object) =>
  request(app, `/${owner}${path}`, { method: 'POST', as: 'client', body });

const changeEmail = (currentPassword: string) =>
  post('/email-change/request', { newEmail: 'second@example.org', currentPassword });
const changePassword = (currentPassword: string, newPassword = 'Kh1mba!Zwelithu#7') =>
  post('/password', { currentPassword, newPassword });
/** The code of the second step is made for one session, so the token names it. */
const sendCode = () =>
  app.request(`/${owner}/2fa/send-code`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer x.${btoa(JSON.stringify({ session_id: 'this-browser' }))}.x`,
      'x-test-role': 'client',
    },
  });

beforeEach(() => {
  kvStore.clear();
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  gotrue.signInError = null;
  gotrue.lookupError = null;
  gotrue.sessions = new Set(['this-browser', 'phone']);
  gotrue.recoveryLink.mockResolvedValue({
    data: { properties: { action_link: 'https://example.com/recover' } },
    error: null,
  });
});

it('keeps the person signed in everywhere when they start an email change', async () => {
  expect((await changeEmail(PASSWORD)).status).toBe(200);
  expect([...gotrue.sessions]).toEqual(['this-browser', 'phone']);
});

it.each([
  [404, { message: 'User not found', status: 404 }, 'User not found'],
  [
    500,
    { message: 'Database error finding user', status: 500 },
    'Your account could not be read just now. Please try again.',
  ],
])('answers %i when the account lookup says %j', async (status, lookupError, words) => {
  gotrue.lookupError = lookupError;
  for (const ask of [() => changeEmail(PASSWORD), () => changePassword(PASSWORD), sendCode]) {
    const response = await ask();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ success: false, error: words });
  }
});

it('ends every session but this one when they change their password', async () => {
  expect((await changePassword(PASSWORD)).status).toBe(200);
  expect([...gotrue.sessions]).toEqual(['this-browser']);
});

it.each([
  ['Tr0ut!9x', 'at least 12 characters'],
  ['navigatewealth', 'at least 3 of'],
])('holds a new password to the sign-up rule: %s', async (newPassword, reason) => {
  const refused = await changePassword(PASSWORD, newPassword);
  expect(refused.status).toBe(400);
  expect((await refused.json()).error).toContain(reason);
});

it('lets staff send the random password that nobody is told', async () => {
  // Two letters in a row or three alike are chance in a random string.
  const newPassword = 'Aa1!' + '0123abcddd'.repeat(5);
  const reset = (value: string) =>
    request(app, '/somebody-else/password', {
      method: 'POST',
      as: 'admin',
      body: { currentPassword: 'admin-override', newPassword: value },
    });
  expect((await reset(newPassword)).status).toBe(200);
  expect((await reset('Tr0ut!9x')).status).toBe(400);
});

it.each([
  ['went out', () => vi.mocked(sendEmail).mockResolvedValueOnce(true), true],
  ['was refused', () => vi.mocked(sendEmail).mockResolvedValueOnce(false), false],
  ['failed', () => vi.mocked(sendEmail).mockRejectedValueOnce(new Error('down')), false],
  [
    'had no link to carry',
    () => gotrue.recoveryLink.mockResolvedValue({ data: null, error: new Error('no') }),
    false,
  ],
])('tells staff whether the email with the reset link %s', async (_how, arrange, linkSent) => {
  arrange();
  const reset = await request(app, '/somebody-else/password', {
    method: 'POST',
    as: 'admin',
    body: {
      currentPassword: 'admin-override',
      newPassword: 'Kh1mba!Zwelithu#7',
      emailPassword: true,
    },
  });
  // The password has been changed either way.
  expect(await reset.json()).toMatchObject({ success: true, linkSent });
  expect(vi.mocked(AdminAuditService.record)).toHaveBeenLastCalledWith(
    expect.objectContaining({ metadata: expect.objectContaining({ emailedResetLink: linkSent }) }),
  );
});

it('writes to a client about their own password, not about the admin panel', async () => {
  await request(app, '/somebody-else/password', {
    method: 'POST',
    as: 'admin',
    body: { currentPassword: 'x', newPassword: 'Kh1mba!Zwelithu#7', emailPassword: true },
  });
  const [body] = vi.mocked(createEmailTemplate).mock.lastCall ?? [];
  expect(body).toContain('Your Navigate Wealth password has been reset by an administrator.');
  expect(body).not.toMatch(/admin panel/i);
});

it.each([
  ['an email change', changeEmail],
  ['a password change', (current: string) => changePassword(current)],
])('says the password is wrong only when it is, for %s', async (_what, change) => {
  const wrong = await change('Not-My-Pass-9');
  expect(wrong.status).toBe(400);
  expect((await wrong.json()).error).toBe('Current password is incorrect');

  for (const signInError of [
    { message: 'Request rate limit reached', status: 429 },
    { message: 'Database error querying schema', status: 500 },
    { message: 'fetch failed' },
  ]) {
    gotrue.signInError = signInError;
    const failed = await change(PASSWORD);
    expect(failed.status).toBe(500);
    expect((await failed.json()).error).toMatch(/could not check your current password/i);
  }
});
