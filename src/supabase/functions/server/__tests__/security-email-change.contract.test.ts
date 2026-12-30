// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore, request, DEFAULT_TEST_USER as owner } from './helpers/contract-harness.ts';
import app from '../security-email-change-routes.ts';
import { emailChangeKey } from '../security-shared.ts';

const { announce, deliver, update, store, notice, verify, limit, follow } = vi.hoisted(() => ({
  announce: vi.fn(),
  follow: vi.fn(),
  limit: vi.fn(),
  deliver: vi.fn(),
  update: vi.fn(),
  store: vi.fn(),
  notice: vi.fn(),
  verify: vi.fn(),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAuth: (await import('./helpers/contract-harness.ts')).makeRoleGate([
    'client',
    'super_admin',
  ]),
}));
vi.mock('../email-service.ts', () => ({}));
vi.mock('../rateLimiter.ts', () => ({ checkRateLimit: limit }));
// What the newsletter does with it: client-address-change.contract.test.ts.
vi.mock('../client-newsletter.ts', () => ({ followNewAddress: follow }));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: { id: owner, email: 'first@example.org' } } }),
        updateUserById: update,
      },
    },
  }),
}));
vi.mock('../security-shared.ts', async (original) => ({
  ...(await original<typeof import('../security-shared.ts')>()),
  verifyCurrentPassword: verify,
  updateStoredPrimaryEmail: store,
  writeActivityLog: vi.fn(),
  sendEmailChangeInitiatedNotice: announce,
  sendEmailChangeCodeEmail: deliver,
  sendEmailChangeCompletedNotice: notice,
}));

const key = emailChangeKey(owner);
const newEmail = 'second@example.org';
const input = { newEmail, currentPassword: 'fixture' };
function post(action: string, body: object, user = owner) {
  return request(app, '/' + owner + '/email-change/' + action, {
    body,
    user,
    method: 'POST',
    as: 'client',
  });
}
async function start() {
  const response = await post('request', input);
  expect(response.status).toBe(200);
  const { pendingEmailChange } = await response.json();
  expect(pendingEmailChange.requiresCurrentEmailCode).toBe(true);
  expect(pendingEmailChange).not.toHaveProperty('newEmailCodeHash');
  return {
    requestId: pendingEmailChange.requestId,
    currentEmailCode: deliver.mock.calls[0][1],
    newEmailCode: deliver.mock.calls[1][1],
  };
}
beforeEach(() => {
  kvStore.clear();
  vi.resetAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  verify.mockResolvedValue(true);
  update.mockResolvedValue({ error: null });
  limit.mockResolvedValue({ allowed: true });
});

it('requires owner access and password confirmation before mailing distinct addresses', async () => {
  for (const action of ['request', 'resend', 'verify']) {
    expect((await post(action, input, 'unrelated')).status).toBe(403);
  }
  expect((await post('request', { newEmail })).status).toBe(400);
  expect((await post('request', { ...input, newEmail: 'FIRST@example.org' })).status).toBe(400);
  verify.mockResolvedValueOnce(false);
  expect((await post('request', input)).status).toBe(400);
  expect(deliver).not.toHaveBeenCalled();
  expect(kvStore.has(key)).toBe(false);
});

it("writes to the relative's mailbox where a client uses one, not to their made-up sign-in address", async () => {
  kvStore.set(`user_profile:${owner}:personal_info`, {
    sharedEmail: { contactEmail: 'mother@example.org', signInEmail: 'first@example.org' },
  });
  const codes = await start();
  expect(deliver.mock.calls.map(([to]) => to)).toEqual(['mother@example.org', newEmail]);
  expect(announce).toHaveBeenCalledWith('mother@example.org', newEmail, 'Account owner');
  await post('resend', { target: 'current', requestId: codes.requestId });
  expect(deliver).toHaveBeenLastCalledWith('mother@example.org', expect.any(String), 'current');
  await post('verify', { ...codes, currentEmailCode: deliver.mock.lastCall?.[1] });
  expect(notice).toHaveBeenCalledExactlyOnceWith('mother@example.org', newEmail);
});

it('resends only to the requested mailbox and ignores stale sessions', async () => {
  const codes = await start();
  for (const action of ['resend', 'verify']) {
    expect((await post(action, { ...codes, target: 'both', requestId: 'stale' })).status).toBe(409);
  }
  expect(deliver).toHaveBeenCalledTimes(2);
  for (const [target, email] of [
    ['new', newEmail],
    ['current', 'first@example.org'],
  ]) {
    deliver.mockClear();
    expect((await post('resend', { target, requestId: codes.requestId })).status).toBe(200);
    expect(deliver.mock.calls.map(([to, , label]) => [to, label])).toEqual([[email, target]]);
  }
  expect(update).not.toHaveBeenCalled();
});

it('says in the email whether the code goes to the colleague who is making the change', async () => {
  const start = (as: 'super_admin' | 'client', user: string) =>
    request(app, `/${owner}/email-change/request`, { method: 'POST', body: input, as, user });
  const again = () => post('resend', { target: 'new' });

  expect((await start('super_admin', 'a-colleague')).status).toBe(200);
  expect((await again()).status).toBe(200);
  const toStaff = [newEmail, expect.any(String), 'new', true];
  expect(deliver.mock.calls).toEqual([toStaff, toStaff]);

  deliver.mockClear();
  expect((await start('client', owner)).status).toBe(200);
  expect((await again()).status).toBe(200);
  const newOnes = deliver.mock.calls.filter(([, , label]) => label === 'new');
  expect(newOnes.map(([, , , givenToStaff]) => givenToStaff)).toEqual([false, false]);
});

it('updates the profile only after both addresses and the identity provider confirm the change', async () => {
  const codes = await start();
  expect((await post('verify', { newEmailCode: codes.newEmailCode })).status).toBe(400);
  expect(update).not.toHaveBeenCalled();
  update.mockResolvedValueOnce({ error: { message: 'unavailable' } });
  expect((await post('verify', codes)).status).toBe(400);
  expect(store).not.toHaveBeenCalled();
  expect(kvStore.has(key)).toBe(true);
  notice.mockRejectedValueOnce(new Error('mail failed'));
  const result = await post('verify', codes);
  expect(await result.json()).toMatchObject({
    success: true,
    email: newEmail,
    requiresReauth: true,
  });
  expect(store).toHaveBeenCalledExactlyOnceWith(owner, newEmail);
  expect(follow).toHaveBeenCalledExactlyOnceWith(owner, 'first@example.org', newEmail);
  expect(kvStore.has(key)).toBe(false);
  expect((await post('verify', codes)).status).toBe(404);
});

it('clears a pending change on a delivery failure', async () => {
  deliver.mockRejectedValueOnce(new Error('mailer unavailable'));
  expect((await post('request', input)).status).toBe(500);
  expect(kvStore.has(key)).toBe(false);
  expect(update).not.toHaveBeenCalled();
});

it.each(['current', 'new'])('replaces an expired code for the %s mailbox', async (target) => {
  const codes = await start();
  kvStore.set(key, {
    ...(kvStore.get(key) as object),
    expiresAt: new Date(Date.now() + 30_000).toISOString(),
    [target + 'EmailCodeExpiresAt']: new Date(0).toISOString(),
  });
  const response = await post('verify', codes);
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/expired. Please request a fresh one/);
  expect(update).not.toHaveBeenCalled();

  deliver.mockClear();
  const resent = await post('resend', { target, requestId: codes.requestId });
  expect(resent.status).toBe(200);
  // The fresh code lives its ten minutes, though the request had seconds left.
  const { pendingEmailChange } = await resent.json();
  expect(Date.parse(pendingEmailChange.expiresAt) - Date.now()).toBeGreaterThan(10 * 60_000);
  const fresh = { ...codes, [target + 'EmailCode']: deliver.mock.calls[0][1] };
  expect((await post('verify', fresh)).status).toBe(200);
});

it.each(['current', 'new'])('a fresh %s code does not come with fresh tries', async (target) => {
  const codes = await start();
  const wrong = { ...codes, [target + 'EmailCode']: 'wrong!' };
  for (let tries = 1; tries < 5; tries++) {
    expect((await post('verify', wrong)).status).toBe(400);
    expect(kvStore.has(key)).toBe(true);
    await post('resend', { target, requestId: codes.requestId });
  }
  expect((await (await post('verify', wrong)).json()).error).toMatch(/Too many incorrect/);
  expect(kvStore.has(key)).toBe(false);
});

it.each(['request', 'resend', 'verify'])('stops a long run of %s calls', async (action) => {
  const codes = await start();
  const reason = 'Too many attempts. Please try again in 30 minutes.';
  limit.mockResolvedValue({ allowed: false, reason });
  for (const effect of [deliver, verify, update]) effect.mockClear();
  const refused = await post(action, { ...input, ...codes });
  expect(refused.status).toBe(429);
  expect((await refused.json()).error).toBe(reason);
  // One count for the account, whichever step is repeated.
  expect(limit).toHaveBeenLastCalledWith(owner, 'email_change', expect.anything());
  for (const effect of [deliver, verify, update]) expect(effect).not.toHaveBeenCalled();
});

it.each(['current', 'new'])('discards incomplete %s confirmation records', async (target) => {
  const codes = await start();
  const requestRow = kvStore.get(key) as Record<string, unknown>;
  delete requestRow[target + 'EmailCodeExpiresAt'];
  const response = await post('verify', codes);
  expect(response.status).toBe(400);
  expect(kvStore.has(key)).toBe(false);
  expect(update).not.toHaveBeenCalled();
});
