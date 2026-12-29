/**
 * Accounts for colleagues
 * =======================
 *
 * Two ways in: an invitation by email, and an account that an administrator
 * makes on the spot. Whoever comes in either way must carry the role the server
 * reads (`app_metadata.role`), or the server takes them for a client. What goes
 * wrong on the way has to be said, and may leave nothing behind that nobody
 * can see.
 *
 * Real collaborators: the personnel routes, their service and the role gates
 * against the in-memory KV. Only Supabase's sign-in client and the email are
 * stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => (key.includes('EMAIL') ? '' : `test-${key}`) },
  };
  return {
    me: { id: 'thandi', app_metadata: { role: 'admin' } } as Record<string, unknown>,
    getUserById: vi.fn(),
    createUser: vi.fn(),
    updateUserById: vi.fn(),
    deleteUser: vi.fn(),
    inviteUserByEmail: vi.fn(),
    generateLink: vi.fn(),
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: auth.me }, error: null }), admin: auth },
  }),
}));
vi.mock('../email-service.ts', () => ({ sendEmail: vi.fn(async () => true) }));

import { kvStore, request } from './helpers/contract-harness.ts';
import app from '../client-management-personnel-routes.ts';
import { sendEmail } from '../email-service.ts';

const SITE = 'https://www.navigatewealth.co';
const nomsa = {
  email: 'nomsa@example.test',
  firstName: 'Nomsa',
  lastName: 'Made-Up',
  role: 'compliance',
};
const NOMSA = 'personnel:profile:nomsa';

/** Ask as a browser on the site does. */
const ask = async (path: string, body: unknown = {}) => {
  const answer = await app.request(path, {
    method: 'POST',
    headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json', Origin: SITE },
    body: JSON.stringify(body),
  });
  return { status: answer.status, body: (await answer.json()) as Record<string, never> };
};
const may = (capabilities: string[]) =>
  kvStore.set('permissions:thandi', {
    personnelId: 'thandi',
    modules: { personnel: { access: true, capabilities } },
  });

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  auth.me = { id: 'thandi', app_metadata: { role: 'admin' } };
  may(['create', 'edit', 'delete']);
  auth.createUser.mockResolvedValue({ data: { user: { id: 'nomsa' } }, error: null });
  auth.inviteUserByEmail.mockResolvedValue({ data: { user: { id: 'nomsa' } }, error: null });
  auth.updateUserById.mockResolvedValue({ data: {}, error: null });
  auth.deleteUser.mockResolvedValue({ data: {}, error: null });
  auth.getUserById.mockImplementation(async (id: string) => ({
    data: { user: { id } },
    error: null,
  }));
  auth.generateLink.mockResolvedValue({
    data: { properties: { action_link: 'https://auth.test/verify?token=own-password' } },
    error: null,
  });
  vi.mocked(sendEmail).mockResolvedValue(true);
});

describe('an account made on the spot', () => {
  it('carries the role the server reads, and a link to choose a password with', async () => {
    const { status, body } = await ask('/create-account', nomsa);
    expect(status).toBe(200);
    expect(body.data).toMatchObject({
      profile: { id: 'nomsa', status: 'active', role: 'compliance' },
      recoveryLink: 'https://auth.test/verify?token=own-password',
    });
    const [account] = auth.createUser.mock.calls[0];
    expect(account).toMatchObject({
      email: 'nomsa@example.test',
      email_confirm: true,
      app_metadata: { role: 'compliance' },
    });
    // Nobody is told the first password: it only keeps the account shut.
    expect(account.password).toHaveLength(24);
    expect(JSON.stringify(body)).not.toContain(account.password);
    expect(auth.generateLink).toHaveBeenCalledWith({
      type: 'recovery',
      email: 'nomsa@example.test',
      options: { redirectTo: `${SITE}/reset-password` },
    });
    expect(kvStore.get(NOMSA)).toMatchObject({ firstName: 'Nomsa', status: 'active' });
  });

  it('stands even when no link could be made for it', async () => {
    auth.generateLink.mockResolvedValue({ data: null, error: { message: 'down' } });
    expect((await ask('/create-account', nomsa)).body.data).toMatchObject({
      profile: { id: 'nomsa' },
      recoveryLink: null,
    });
    auth.generateLink.mockRejectedValue(new Error('connection lost'));
    expect((await ask('/create-account', nomsa)).body.data).toMatchObject({ recoveryLink: null });
  });

  it.each([
    [{ status: 422, message: 'taken' }],
    [{ status: 400, message: 'A user with this address has already been registered' }],
    [{ status: 400, message: 'taken', code: 'email_exists' }],
  ])('says that the address is taken: %o', async (error) => {
    auth.createUser.mockResolvedValue({ data: { user: null }, error });
    const { status, body } = await ask('/create-account', nomsa);
    expect(status).toBe(409);
    expect(body.error).toBe('A user with email nomsa@example.test already exists');
    expect(kvStore.has(NOMSA)).toBe(false);
  });

  it('passes on what else the sign-in service says', async () => {
    auth.createUser.mockResolvedValue({
      data: { user: null },
      error: Object.assign(new Error('Too many requests'), { status: 429 }),
    });
    const { status, body } = await ask('/create-account', nomsa);
    expect([status, body.error]).toEqual([429, 'Too many requests']);
    expect(kvStore.has(NOMSA)).toBe(false);
  });
});

describe('who may let somebody in', () => {
  it.each(['/invite', '/create-account'])('nobody above themselves: %s', async (path) => {
    const { status, body } = await ask(path, { ...nomsa, role: 'super_admin' });
    expect([status, body.error]).toEqual([403, 'Cannot assign super_admin role']);
    expect(auth.createUser).not.toHaveBeenCalled();
    expect(auth.inviteUserByEmail).not.toHaveBeenCalled();
  });

  it.each(['/invite', '/create-account', '/resend-invite/nomsa'])(
    'nobody without the right to add colleagues: %s',
    async (path) => {
      may(['view']);
      expect((await ask(path, nomsa)).status).toBe(403);
      auth.me = { id: 'thandi', app_metadata: { role: 'adviser' } };
      expect((await ask(path, nomsa)).status).toBe(403);
      expect(auth.createUser).not.toHaveBeenCalled();
      expect(auth.inviteUserByEmail).not.toHaveBeenCalled();
    },
  );

  it.each(['/invite', '/create-account'])('nobody without a name and address: %s', async (path) => {
    const { status, body } = await ask(path, { ...nomsa, email: 'nomsa', firstName: '' });
    expect([status, body.error]).toEqual([400, 'Validation failed']);
    expect(JSON.stringify(body)).toContain('email');
    expect(auth.createUser).not.toHaveBeenCalled();
    expect(auth.inviteUserByEmail).not.toHaveBeenCalled();
  });
});

describe('an invitation', () => {
  it('leads to the page where they choose a password, and waits until they come', async () => {
    const { status, body } = await ask('/invite', nomsa);
    expect(status).toBe(200);
    expect(body.data).toMatchObject({ id: 'nomsa', status: 'pending', role: 'compliance' });
    expect(auth.inviteUserByEmail.mock.calls[0]).toMatchObject([
      'nomsa@example.test',
      { redirectTo: `${SITE}/auth/callback?type=invite`, data: { invited: true } },
    ]);
  });

  it('is not recorded when the sign-in service refuses it', async () => {
    auth.inviteUserByEmail.mockResolvedValue({
      data: { user: null },
      error: Object.assign(new Error('Already registered'), { status: 422 }),
    });
    const { status, body } = await ask('/invite', nomsa);
    expect([status, body.error]).toEqual([422, 'Already registered']);
    expect(kvStore.has(NOMSA)).toBe(false);
  });

  describe('sent again to somebody whose account exists already', () => {
    const FIRST = '2026-12-01T08:00:00.000Z';
    beforeEach(() => {
      kvStore.set(NOMSA, { ...nomsa, id: 'nomsa', status: 'pending', invitedAt: FIRST });
      auth.inviteUserByEmail.mockResolvedValue({
        data: { user: null },
        error: { status: 422, message: 'already been registered' },
      });
    });
    const invitedAt = () => (kvStore.get(NOMSA) as { invitedAt: string }).invitedAt;

    it('goes out as our own email with a new link', async () => {
      expect((await ask('/resend-invite/nomsa')).status).toBe(200);
      expect(auth.generateLink).toHaveBeenCalledWith({
        type: 'magiclink',
        email: 'nomsa@example.test',
        options: { redirectTo: `${SITE}/auth/callback?type=invite` },
      });
      expect(vi.mocked(sendEmail).mock.calls[0][0]).toMatchObject({ to: 'nomsa@example.test' });
      expect(vi.mocked(sendEmail).mock.calls[0][0].html).toContain('token=own-password');
      expect(invitedAt()).not.toBe(FIRST);
    });

    it.each([
      [
        'no link could be made',
        () => auth.generateLink.mockResolvedValue({ data: null, error: { message: 'down' } }),
        'Failed to generate invite link: down',
      ],
      [
        'the link came back empty',
        () => auth.generateLink.mockResolvedValue({ data: { properties: {} }, error: null }),
        'generateLink succeeded but returned no action_link',
      ],
      [
        'the email was refused',
        () => vi.mocked(sendEmail).mockResolvedValue(false),
        'Failed to send invitation email. Please check SendGrid configuration.',
      ],
    ])('is not called sent when %s', async (_why, fault, says) => {
      fault();
      const { status, body } = await ask('/resend-invite/nomsa');
      expect([status, body.error]).toEqual([500, says]);
      expect(invitedAt()).toBe(FIRST);
    });

    it('is not called sent when the sign-in service does not answer', async () => {
      auth.inviteUserByEmail.mockResolvedValue({
        data: { user: null },
        error: Object.assign(new Error('Service unavailable'), { status: 503 }),
      });
      expect((await ask('/resend-invite/nomsa')).status).toBe(503);
      expect(sendEmail).not.toHaveBeenCalled();
      expect(invitedAt()).toBe(FIRST);
    });
  });
});

describe('writing the roles to the accounts', () => {
  const account = (id: string, role?: string) => ({
    data: { user: { id, app_metadata: { role }, user_metadata: { role } } },
    error: null,
  });
  const repair = async () =>
    (await ask('/maintenance/backfill-roles', { dryRun: false })).body as unknown as {
      updated: number;
      skipped: number;
      errors: number;
      details: { id: string; action: string; reason: string }[];
    };

  it('goes on when one account cannot be read or changed, and names it', async () => {
    auth.me = { id: 'lerato', app_metadata: { role: 'super_admin' } };
    for (const id of ['done', 'gone', 'broken', 'stuck', 'new']) {
      kvStore.set(`personnel:profile:${id}`, { id, email: `${id}@example.test`, role: 'adviser' });
    }
    auth.getUserById.mockImplementation(async (id: string) => {
      if (id === 'gone') return { data: { user: null }, error: null };
      if (id === 'broken') throw new Error('connection lost');
      return account(id, id === 'done' ? 'adviser' : undefined);
    });
    auth.updateUserById.mockImplementation(async (id: string) => ({
      data: {},
      error: id === 'stuck' ? { message: 'locked' } : null,
    }));

    const answer = await repair();
    expect(answer).toMatchObject({ updated: 1, skipped: 1, errors: 3 });
    expect(Object.fromEntries(answer.details.map((d) => [d.id, [d.action, d.reason]]))).toEqual({
      done: ['skipped', 'Role already matches'],
      gone: ['error', 'Auth user not found'],
      broken: ['error', 'connection lost'],
      stuck: ['error', 'Update failed: locked'],
      new: ['updated', "Updated role from '(none)' to 'adviser'"],
    });
  });
});

describe('the team, by who asks', () => {
  const people = ['thandi', 'sipho'];
  beforeEach(() => {
    for (const id of people) {
      kvStore.set(`personnel:profile:${id}`, { id, email: `${id}@example.test`, status: 'active' });
    }
  });
  it.each([
    ['compliance', people],
    ['adviser', ['thandi']],
    ['paraplanner', ['thandi']],
    ['viewer', []],
  ])('%s sees %o', async (role, seen) => {
    auth.me = { id: 'thandi', app_metadata: { role } };
    const answer = await (await request(app, '/list')).json();
    expect((answer.data ?? []).map((p: { id: string }) => p.id).sort()).toEqual([...seen].sort());
  });
});
