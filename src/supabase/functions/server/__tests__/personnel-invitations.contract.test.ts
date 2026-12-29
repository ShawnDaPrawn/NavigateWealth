/**
 * Invitations to colleagues: open until the person signs in
 * =========================================================
 *
 * An invited colleague is stored as `pending`. Supabase Auth notes the moment
 * they open the invitation, but the record stayed pending for good, so a
 * colleague at work could not be given a task or suspended, and "Cancel
 * invitation" still deleted the account they sign in with.
 *
 * Accounts from before the role was kept on them: the server takes those
 * colleagues for clients until the repair at the end has run.
 *
 * Real collaborators: the personnel routes, their service and the task
 * directory against the in-memory KV. Only Supabase's sign-in client and the
 * email are stand-ins.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

interface Account {
  id: string;
  last_sign_in_at?: string;
  app_metadata: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

const auth = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => (key.includes('EMAIL') ? '' : `test-${key}`) },
  };
  return {
    accounts: new Map<string, Account>(),
    down: false,
    deleteUser: vi.fn(),
    inviteUserByEmail: vi.fn(),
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
    auth: {
      // Every request of these tests is Thandi's, an administrator.
      getUser: async () => ({ data: { user: auth.accounts.get('thandi') }, error: null }),
      admin: {
        getUserById: async (id: string) => {
          if (auth.down) return { data: { user: null }, error: { status: 503, message: 'down' } };
          const user = auth.accounts.get(id);
          return user
            ? { data: { user }, error: null }
            : { data: { user: null }, error: { status: 404, message: 'User not found' } };
        },
        updateUserById: async (id: string, change: Partial<Account>) => {
          const user = auth.accounts.get(id);
          if (user) auth.accounts.set(id, { ...user, ...change });
          return { data: { user }, error: null };
        },
        deleteUser: auth.deleteUser,
        inviteUserByEmail: auth.inviteUserByEmail,
        generateLink: async () => ({
          data: { properties: { action_link: 'https://auth.test/verify?token=again' } },
          error: null,
        }),
      },
    },
  }),
}));
vi.mock('../email-service.ts', () => ({ sendEmail: vi.fn(async () => true) }));

import { kvStore, request } from './helpers/contract-harness.ts';
import { getTaskDirectory } from '../task-directory.ts';
import app from '../client-management-personnel-routes.ts';
import { sendEmail } from '../email-service.ts';

const INVITED = '2026-12-01T08:00:00.000Z';
const NOMSA = 'personnel:profile:nomsa';
type Stored = { status: string; phone?: string; fscaStatus?: string };
const stored = () => kvStore.get(NOMSA) as Stored | undefined;

const list = async () => ((await (await request(app, '/list')).json()) as { data: Stored[] }).data;

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  auth.down = false;
  auth.accounts.clear();
  auth.accounts.set('thandi', { id: 'thandi', app_metadata: { role: 'admin' } });
  auth.accounts.set('nomsa', { id: 'nomsa', app_metadata: { role: 'adviser' } });
  auth.deleteUser.mockResolvedValue({ data: {}, error: null });
  auth.inviteUserByEmail.mockResolvedValue({ data: { user: { id: 'nomsa' } }, error: null });
  kvStore.set('permissions:thandi', {
    personnelId: 'thandi',
    modules: { personnel: { access: true, capabilities: ['create', 'edit', 'delete'] } },
  });
  kvStore.set(NOMSA, {
    id: 'nomsa',
    email: 'nomsa@example.test',
    firstName: 'Nomsa',
    lastName: 'Made-Up',
    role: 'adviser',
    status: 'pending',
    invitedAt: INVITED,
    updatedAt: INVITED,
  });
  kvStore.set('permissions:nomsa', {
    personnelId: 'nomsa',
    modules: { tasks: { access: true, capabilities: ['view'] } },
  });
});

const nomsaSignsIn = () =>
  auth.accounts.set('nomsa', {
    id: 'nomsa',
    app_metadata: { role: 'adviser' },
    last_sign_in_at: '2026-12-02T09:00:00.000Z',
  });

describe('the team', () => {
  it('leaves an invitation nobody has opened as it is', async () => {
    expect((await list())[0].status).toBe('pending');
    expect(stored()?.status).toBe('pending');
    expect((await getTaskDirectory('thandi')).people).toEqual([]);
  });

  it('shows a colleague who has signed in as active, and remembers it', async () => {
    nomsaSignsIn();
    expect((await list())[0].status).toBe('active');
    expect(stored()?.status).toBe('active');
  });

  it('lets a colleague who has signed in be given a task at once', async () => {
    nomsaSignsIn();
    expect((await getTaskDirectory('thandi')).people.map((p) => p.name)).toEqual(['Nomsa Made-Up']);
  });

  it('is still listed when the sign-in service does not answer', async () => {
    nomsaSignsIn();
    auth.down = true;
    expect((await list())[0].status).toBe('pending');
  });

  it('never makes a suspended colleague active again', async () => {
    nomsaSignsIn();
    kvStore.set(NOMSA, { ...stored(), status: 'suspended' });
    expect((await list())[0].status).toBe('suspended');
  });
});

describe('cancelling an invitation', () => {
  const cancel = () => request(app, '/invite/nomsa', { method: 'DELETE' });

  it('removes the account and the record of somebody who never came', async () => {
    expect((await cancel()).status).toBe(200);
    expect(auth.deleteUser).toHaveBeenCalledWith('nomsa');
    expect(stored()).toBeUndefined();
  });

  it('is refused for a colleague who works here already', async () => {
    nomsaSignsIn();
    const answer = await cancel();
    expect(answer.status).toBe(409);
    expect(((await answer.json()) as { error: string }).error).toMatch(/Suspend their access/);
    expect(auth.deleteUser).not.toHaveBeenCalled();
    expect(stored()?.status).toBe('active');
  });

  it('is refused while nobody can say whether they have come', async () => {
    auth.down = true;
    expect((await cancel()).status).not.toBe(200);
    expect(auth.deleteUser).not.toHaveBeenCalled();
    expect(stored()?.status).toBe('pending');
  });

  it('keeps the record when the account could not be removed, so it can be tried again', async () => {
    auth.deleteUser.mockResolvedValue({ data: null, error: { status: 500, message: 'down' } });
    const answer = await cancel();
    expect(answer.status).toBe(502);
    expect(((await answer.json()) as { error: string }).error).toMatch(/still stands/);
    expect(stored()?.status).toBe('pending');
    expect(kvStore.has('permissions:nomsa')).toBe(true);
  });

  it('clears up after an account that is gone already', async () => {
    auth.accounts.delete('nomsa');
    auth.deleteUser.mockResolvedValue({
      data: null,
      error: { status: 404, message: 'User not found' },
    });
    expect((await cancel()).status).toBe(200);
    expect(stored()).toBeUndefined();
  });
});

describe('sending an invitation again', () => {
  const resend = () => request(app, '/resend-invite/nomsa', { method: 'POST' });

  it('is refused, with the way out, once they have signed in', async () => {
    nomsaSignsIn();
    const answer = await resend();
    expect(answer.status).toBe(409);
    expect(((await answer.json()) as { error: string }).error).toMatch(/Reset password/);
    expect(auth.inviteUserByEmail).not.toHaveBeenCalled();
  });

  // Invitations from before the role was recorded on the account: whoever
  // accepted one of those was a client to the server.
  it('records the role on an account that has none', async () => {
    auth.accounts.set('nomsa', { id: 'nomsa', app_metadata: {} });
    expect((await resend()).status).toBe(200);
    expect(auth.accounts.get('nomsa')?.app_metadata).toEqual({ role: 'adviser' });
  });

  it('says in the email how to get a new link once this one has run out', async () => {
    const error = { status: 422, message: 'This address has already been registered' };
    auth.inviteUserByEmail.mockResolvedValueOnce({ data: {}, error });
    expect((await resend()).status).toBe(200);
    const { html } = vi.mocked(sendEmail).mock.lastCall![0];
    expect(html).toContain('href="https://auth.test/verify?token=again"');
    expect(html).toContain('href="https://www.navigatewealth.co/forgot-password"');
  });
});

describe('a new colleague', () => {
  it('has no FSP status until somebody records one', async () => {
    kvStore.delete(NOMSA);
    const answer = await request(app, '/invite', {
      method: 'POST',
      body: {
        email: 'nomsa@example.test',
        firstName: 'Nomsa',
        lastName: 'Made-Up',
        role: 'adviser',
      },
    });
    expect(answer.status).toBe(200);
    expect(stored()?.status).toBe('pending');
    expect(stored()?.fscaStatus).toBeUndefined();
  });
});

describe('accounts that do not carry their role', () => {
  const repair = (dryRun: boolean) =>
    request(app, '/maintenance/backfill-roles', { method: 'POST', body: { dryRun } });
  const answerOf = async (response: Promise<Response>) =>
    (await (await response).json()) as { updated: number; details: Record<string, unknown>[] };

  beforeEach(() => {
    auth.accounts.set('thandi', { id: 'thandi', app_metadata: { role: 'super_admin' } });
    auth.accounts.set('nomsa', {
      id: 'nomsa',
      app_metadata: { provider: 'email' },
      user_metadata: { firstName: 'Nomsa' },
    });
  });

  it('are named with what the server takes the person for, and left alone at first', async () => {
    const found = await answerOf(repair(true));
    expect(found.updated).toBe(1);
    expect(found.details).toEqual([
      expect.objectContaining({ id: 'nomsa', kvRole: 'adviser', serverRole: 'client' }),
    ]);
    expect(auth.accounts.get('nomsa')?.app_metadata).toEqual({ provider: 'email' });
  });

  it('get it when asked, and keep the rest of what is on them', async () => {
    expect((await answerOf(repair(false))).updated).toBe(1);
    expect(auth.accounts.get('nomsa')).toMatchObject({
      app_metadata: { provider: 'email', role: 'adviser' },
      user_metadata: { firstName: 'Nomsa', role: 'adviser' },
    });
    expect(await answerOf(repair(true))).toMatchObject({
      updated: 0,
      details: [expect.objectContaining({ serverRole: 'adviser' })],
    });
  });

  it('can be repaired by a super admin alone', async () => {
    auth.accounts.set('thandi', { id: 'thandi', app_metadata: { role: 'admin' } });
    expect((await repair(false)).status).toBe(403);
    expect(auth.accounts.get('nomsa')?.app_metadata).toEqual({ provider: 'email' });
  });
});
