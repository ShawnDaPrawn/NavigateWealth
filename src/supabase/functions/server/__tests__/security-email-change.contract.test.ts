// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore, request, DEFAULT_TEST_USER as owner } from './helpers/contract-harness.ts';
import app from '../security-email-change-routes.ts';
import { emailChangeKey } from '../security-shared.ts';

const { deliver, update, store, notice, verify } = vi.hoisted(() => ({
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
  requireAuth: (await import('./helpers/contract-harness.ts')).makeRoleGate(['client', 'admin']),
}));
vi.mock('../email-service.ts', () => ({}));
vi.mock('../security-shared.ts', async (original) => ({
  ...(await original<typeof import('../security-shared.ts')>()),
  getSupabase: () => ({
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: { id: owner, email: 'first@example.org' } } }),
        updateUserById: update,
      },
    },
  }),
  verifyCurrentPassword: verify,
  updateStoredPrimaryEmail: store,
  writeActivityLog: vi.fn(),
  sendEmailChangeInitiatedNotice: vi.fn(),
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
  verify.mockResolvedValue(true);
  update.mockResolvedValue({ error: null });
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
    expect(deliver).toHaveBeenCalledExactlyOnceWith(email, expect.any(String), target);
  }
  expect(update).not.toHaveBeenCalled();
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
  expect(kvStore.has(key)).toBe(false);
  expect((await post('verify', codes)).status).toBe(404);
});

it('clears a pending change on a delivery failure', async () => {
  deliver.mockRejectedValueOnce(new Error('mailer unavailable'));
  expect((await post('request', input)).status).toBe(500);
  expect(kvStore.has(key)).toBe(false);
  expect(update).not.toHaveBeenCalled();
});

it.each(['current', 'new'])('aborts on expiry of the %s mailbox confirmation', async (target) => {
  const codes = await start();
  kvStore.set(key, {
    ...(kvStore.get(key) as object),
    [target + 'EmailCodeExpiresAt']: new Date(0).toISOString(),
  });
  const response = await post('verify', codes);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: expect.stringMatching(/expired/) });
  expect(update).not.toHaveBeenCalled();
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
