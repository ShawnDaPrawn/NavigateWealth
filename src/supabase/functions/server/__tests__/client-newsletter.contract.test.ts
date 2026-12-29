/**
 * "I do not agree" under Consents on a client's profile ends the emails nobody
 * asked for. The answer used to be stored and looked at by nothing that sends.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'npm:hono';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => undefined } }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../newsletter-group-service.ts', () => ({
  addNewsletterSubscriber: vi.fn(),
  removeNewsletterSubscriber: vi.fn(),
  backfillLegacyNewsletterSubscribersToGroup: vi.fn(),
}));

import * as kv from '../kv_store.tsx';
import { kvStore, makeRoleGate, request } from './helpers/contract-harness.ts';
import { reconcileClientsToSubscribers } from '../newsletter-service.ts';
import { resolveAudience, SUBSCRIBER_LIST_ID } from '../newsletter-studio-audience.ts';
import { collectArticleNotificationRecipients } from '../publications-notification-recipients.ts';

const { default: profileRoutes } = await import('../client-management-profile-crud-routes.ts');
const app = new Hono();
app.use('*', makeRoleGate(['admin'], 'FORBIDDEN'));
app.route('/', profileRoutes);

const PARENT = '11111111-1111-4111-8111-111111111111';
const CHILD = '22222222-2222-4222-8222-222222222222';
const MAILBOX = 'nomsa@example.test';
const LIST = `newsletter:${MAILBOX}`;
const profileKey = (id: string) => `user_profile:${id}:personal_info`;

let minute = 0;
/** What the profile page and staff's Compliance tab send when an answer changes. */
const answers = (id: string, status: 'granted' | 'declined') =>
  request(app, '/personal-info', {
    method: 'POST',
    body: {
      key: profileKey(id),
      mode: 'merge',
      data: {
        complianceDeclarations: {
          consents: {
            marketing: {
              status,
              recordedAt: `2026-12-29T10:${String(++minute).padStart(2, '0')}Z`,
            },
          },
        },
      },
    },
  });

const newsletterReaches = async () =>
  (await resolveAudience([SUBSCRIBER_LIST_ID])).items.map(({ email }) => email);
const articlesReach = async () =>
  (await collectArticleNotificationRecipients()).map(({ email }) => email);

beforeEach(() => {
  vi.restoreAllMocks();
  kvStore.clear();
  kvStore.set(profileKey(PARENT), {
    userId: PARENT,
    accountStatus: 'approved',
    email: 'Nomsa@example.test',
    firstName: 'Nomsa',
    lastName: 'Made-Up',
    _applicationMeta: { communicationConsent: true },
  });
  kvStore.set(LIST, { email: MAILBOX, name: 'Nomsa Made-Up', confirmed: true, active: true });
});

describe('a client who says no', () => {
  it('gets no newsletter and no article any more', async () => {
    expect(await newsletterReaches()).toEqual([MAILBOX]);
    expect(await articlesReach()).toEqual([MAILBOX]);

    expect((await answers(PARENT, 'declined')).status).toBe(200);

    expect(await newsletterReaches()).toEqual([]);
    expect(await articlesReach()).toEqual([]);
    expect(kvStore.get(LIST)).toMatchObject({ active: false, unsubscribedAt: expect.any(String) });
  });

  it('is not put on the list later, whether they ever stood on it or not', async () => {
    kvStore.delete(LIST);
    await answers(PARENT, 'declined');
    // Under another address too.
    await kv.set(profileKey(PARENT), {
      ...(kvStore.get(profileKey(PARENT)) as object),
      email: 'new@example.test',
    });
    expect(await reconcileClientsToSubscribers()).toMatchObject({ added: 0 });
    expect(await newsletterReaches()).toEqual([]);
  });

  it('comes back with a yes', async () => {
    await answers(PARENT, 'declined');
    await answers(PARENT, 'granted');
    expect(await newsletterReaches()).toEqual([MAILBOX]);
  });

  it('is asked again when the list could not be written', async () => {
    const before = structuredClone(kvStore.get(profileKey(PARENT)));
    vi.spyOn(kv, 'set').mockRejectedValueOnce(new Error('no connection'));
    expect((await answers(PARENT, 'declined')).status).toBe(500);
    expect(kvStore.get(profileKey(PARENT))).toEqual(before);

    expect((await answers(PARENT, 'declined')).status).toBe(200);
    expect(await newsletterReaches()).toEqual([]);
  });
});

describe('the last word counts', () => {
  it('a yes does not undo an unsubscribe made through an email', async () => {
    const left = {
      email: MAILBOX,
      confirmed: true,
      active: false,
      unsubscribedAt: '2026-12-01T08:00:00.000Z',
      removedBy: 'one-click',
    };
    kvStore.set(LIST, left);
    await answers(PARENT, 'granted');
    expect(kvStore.get(LIST)).toEqual(left);
    await answers(PARENT, 'declined');
    await answers(PARENT, 'granted');
    expect(kvStore.get(LIST)).toEqual(left);
  });

  it('a new sign-up after a no stands, whatever else is saved on the profile', async () => {
    await answers(PARENT, 'declined');
    const signedUp = { email: MAILBOX, confirmed: true, active: true };
    kvStore.set(LIST, signedUp);
    const { complianceDeclarations } = kvStore.get(profileKey(PARENT)) as Record<string, unknown>;
    const res = await request(app, '/personal-info', {
      method: 'POST',
      body: {
        key: profileKey(PARENT),
        mode: 'merge',
        data: { title: 'Dr', complianceDeclarations },
      },
    });
    expect(res.status).toBe(200);
    expect(kvStore.get(LIST)).toEqual(signedUp);
  });

  it('puts a client who never stood on the list there with a yes', async () => {
    kvStore.delete(LIST);
    await answers(PARENT, 'granted');
    expect(await newsletterReaches()).toEqual([MAILBOX]);
  });
});

describe('a mailbox that a family shares', () => {
  beforeEach(() => {
    kvStore.set(profileKey(CHILD), {
      userId: CHILD,
      accountStatus: 'approved',
      personalInformation: { firstName: 'Lulu', email: MAILBOX },
      sharedEmail: { contactEmail: MAILBOX, signInEmail: 'nomsa+lulu@example.test' },
    });
  });

  it('stays on the list until nobody there wants the emails', async () => {
    await answers(CHILD, 'declined');
    expect(await newsletterReaches()).toEqual([MAILBOX]);
    await answers(PARENT, 'declined');
    expect(await newsletterReaches()).toEqual([]);
  });

  it('is not kept there by somebody whose account is closed', async () => {
    await kv.set(profileKey(CHILD), {
      ...(kvStore.get(profileKey(CHILD)) as object),
      accountStatus: 'closed',
    });
    await answers(PARENT, 'declined');
    expect(await newsletterReaches()).toEqual([]);
  });
});
