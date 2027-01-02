/**
 * What a client said about the newsletter goes with them to a new address. The
 * records stand under the address, and a change of address left them behind:
 * the newsletter went on to the old one, and somebody who had unsubscribed was
 * written to again at the new one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { users } = vi.hoisted(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test-value' } });
  return { users: new Map<string, { id: string; email: string }>() };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAuth: (await import('./helpers/contract-harness.ts')).makeRoleGate(['client', 'admin']),
  callerMay: () => true,
}));
vi.mock('../rateLimiter.ts', () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      admin: {
        getUserById: async (id: string) => ({ data: { user: users.get(id) }, error: null }),
        listUsers: async () => ({ data: { users: [...users.values()] }, error: null }),
        updateUserById: async (id: string, { email }: { email: string }) => {
          users.set(id, { id, email });
          return { error: null };
        },
      },
    },
  }),
}));
const sendEmail = vi.hoisted(() => vi.fn(async (_mail: { to: string; text: string }) => true));
vi.mock('../email-service.ts', () => ({
  sendEmail,
  createEmailTemplate: (content: string) => content,
  getFooterSettings: async () => ({}),
}));

import * as kv from '../kv_store.tsx';
import app from '../security-email-change-routes.ts';
import { resolveAudience, SUBSCRIBER_LIST_ID } from '../newsletter-studio-audience.ts';
import { kvStore, request } from './helpers/contract-harness.ts';

const PARENT = '11111111-1111-4111-8111-111111111111';
const CHILD = '22222222-2222-4222-8222-222222222222';
const OLD = 'nomsa@example.test';
const NEW = 'nomsa.new@example.test';
const record = (email: string) => kvStore.get(`newsletter:${email}`);
const profileKey = (id: string) => `user_profile:${id}:personal_info`;
/** The answer under "Consents" on the profile. */
function answers(id: string, status: string, recordedAt = '2026-12-01T08:00:00.000Z') {
  kvStore.set(profileKey(id), {
    ...(kvStore.get(profileKey(id)) as object),
    complianceDeclarations: { consents: { marketing: { status, recordedAt } } },
  });
}

/** Staff change the address, and the code that went to the new one is typed in. */
async function change(id: string, newEmail: string) {
  const post = (action: string, body: object) =>
    request(app, `/${id}/email-change/${action}`, {
      method: 'POST',
      body,
      as: 'admin',
      user: 'staff',
    });
  expect((await post('request', { newEmail })).status).toBe(200);
  const mail = sendEmail.mock.calls.findLast(([{ to }]) => to === newEmail)![0];
  const newEmailCode = /address is (\d+)/.exec(mail.text)![1];
  return post('verify', { newEmailCode });
}
const newsletterReaches = async () =>
  (await resolveAudience([SUBSCRIBER_LIST_ID])).items.map(({ email }) => email);

beforeEach(() => {
  sendEmail.mockClear();
  kvStore.clear();
  users.clear();
  users.set(PARENT, { id: PARENT, email: OLD });
  kvStore.set(profileKey(PARENT), {
    userId: PARENT,
    accountStatus: 'approved',
    personalInformation: { firstName: 'Nomsa', email: OLD },
  });
  kvStore.set(`newsletter:${OLD}`, {
    email: OLD,
    name: 'Nomsa Made-Up',
    subscribedAt: '2026-05-01T08:00:00.000Z',
    confirmed: true,
    active: true,
  });
});

describe('a client with an address of their own', () => {
  it('gets the newsletter at the new address, and no longer at the old one', async () => {
    expect((await change(PARENT, NEW)).status).toBe(200);
    expect(await newsletterReaches()).toEqual([NEW]);
    expect(record(NEW)).toMatchObject({ email: NEW, subscribedAt: '2026-05-01T08:00:00.000Z' });
    expect(record(OLD)).toBeUndefined();
  });

  it('stays unsubscribed at the new address, and at the old one', async () => {
    const left = {
      email: OLD,
      confirmed: true,
      active: false,
      unsubscribedAt: '2026-12-01T08:00:00.000Z',
      removedBy: 'one-click',
    };
    kvStore.set(`newsletter:${OLD}`, left);
    await change(PARENT, NEW);
    expect(record(NEW)).toMatchObject({ ...left, email: NEW });
    expect(record(OLD)).toEqual(left);
    expect(await newsletterReaches()).toEqual([]);
  });

  it('takes a sign-up along that they made after refusing the emails on the profile', async () => {
    answers(PARENT, 'declined', '2026-04-01T08:00:00.000Z');
    await change(PARENT, NEW);
    expect(await newsletterReaches()).toEqual([NEW]);
  });

  it('keeps what was said at the new address before', async () => {
    const own = { email: NEW, confirmed: true, active: false, unsubscribedAt: '2026-11-01' };
    kvStore.set(`newsletter:${NEW}`, own);
    await change(PARENT, NEW);
    expect(record(NEW)).toEqual(own);
    expect(await newsletterReaches()).toEqual([]);
  });

  it.each([
    ['never signed up', undefined],
    ['never confirmed the sign-up', { email: OLD, confirmed: false, active: false }],
  ])('is not put on the list by the change if they %s', async (_, stored) => {
    if (stored) kvStore.set(`newsletter:${OLD}`, stored);
    else kvStore.delete(`newsletter:${OLD}`);
    await change(PARENT, NEW);
    expect(record(NEW)).toBeUndefined();
    expect(record(OLD)).toEqual(stored);
  });

  it('has the new address also when the newsletter could not follow', async () => {
    vi.mocked(kv.setIfAbsent).mockRejectedValueOnce(new Error('no connection'));
    expect((await change(PARENT, NEW)).status).toBe(200);
    expect(users.get(PARENT)?.email).toBe(NEW);
    // Nothing is lost: the old record goes only when the new one stands.
    expect(record(OLD)).toMatchObject({ active: true });
  });
});

describe("a client who used a relative's mailbox", () => {
  const ALIAS = 'nomsa+lulu@example.test';
  beforeEach(() => {
    users.set(CHILD, { id: CHILD, email: ALIAS });
    kvStore.set(profileKey(CHILD), {
      userId: CHILD,
      accountStatus: 'approved',
      personalInformation: { firstName: 'Lulu', email: OLD },
      sharedEmail: { contactEmail: OLD, signInEmail: ALIAS, linkedAt: '2026-05-01' },
    });
  });

  it('takes a record along and leaves the relative theirs', async () => {
    await change(CHILD, NEW);
    expect((await newsletterReaches()).sort()).toEqual([NEW, OLD].sort());
  });

  it('is greeted by their own name there, not by the one the mailbox was listed under', async () => {
    await change(CHILD, NEW);
    expect(record(NEW)).toMatchObject({ firstName: 'Lulu', name: 'Lulu' });
    expect(record(OLD)).toMatchObject({ name: 'Nomsa Made-Up' });
  });

  it('takes the mailbox off the list if whoever stays there does not want the emails', async () => {
    answers(PARENT, 'declined');
    await change(CHILD, NEW);
    expect(await newsletterReaches()).toEqual([NEW]);
    expect(record(OLD)).toMatchObject({ active: false, removedBy: 'profile' });
  });

  describe('and refused the emails, which the relative wants', () => {
    beforeEach(() => answers(CHILD, 'declined'));

    it('gets none at the new address either', async () => {
      await change(CHILD, NEW);
      expect(await newsletterReaches()).toEqual([OLD]);
      expect(record(NEW)).toMatchObject({ active: false, removedBy: 'profile' });
    });

    it('has the refusal recorded there also if the mailbox was on no list', async () => {
      // A group can hold a client who is on no list, and writes to them then.
      kvStore.delete(`newsletter:${OLD}`);
      await change(CHILD, NEW);
      expect(record(NEW)).toMatchObject({ active: false, removedBy: 'profile' });
      expect(record(OLD)).toBeUndefined();
    });

    it('does not take a later sign-up of the relative for theirs', async () => {
      kvStore.set(`newsletter:${OLD}`, {
        ...(record(OLD) as object),
        confirmedAt: '2026-12-20T08:00:00.000Z',
      });
      await change(CHILD, NEW);
      expect(await newsletterReaches()).toEqual([OLD]);
    });

    it.each([
      ['ends a sign-up they made there before', '2026-11-01T08:00:00.000Z', [OLD]],
      ['leaves a sign-up they made there afterwards', '2026-12-20T08:00:00.000Z', [NEW, OLD]],
    ])('%s', async (_, confirmedAt, reached) => {
      kvStore.set(`newsletter:${NEW}`, { email: NEW, confirmed: true, active: true, confirmedAt });
      await change(CHILD, NEW);
      expect((await newsletterReaches()).sort()).toEqual([...reached].sort());
    });
  });
});
