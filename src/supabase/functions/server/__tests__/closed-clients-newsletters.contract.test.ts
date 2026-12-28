/** Closed and suspended clients get no bulk email, whatever their subscription says (§25.3). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../communication-repo.ts', () => ({
  getGroupById: async () => null,
  getGroups: async () => ({ data: [] }),
}));
vi.mock('../communication-messaging.ts', () => ({ getAllClients: vi.fn() }));
vi.mock('../newsletter-group-service.ts', () => ({
  addNewsletterSubscriber: vi.fn(),
  backfillLegacyNewsletterSubscribersToGroup: vi.fn(),
}));

import { kvStore } from './helpers/contract-harness.ts';
import { reconcileClientsToSubscribers } from '../newsletter-service.ts';
import {
  listAudienceLists,
  resolveAudience,
  SUBSCRIBER_LIST_ID,
} from '../newsletter-studio-audience.ts';
import { collectArticleNotificationRecipients } from '../publications-notification-recipients.ts';

const REACHABLE = ['family@example.com', 'open@example.com'];

beforeEach(() => {
  kvStore.clear();
  for (const [userId, accountStatus, email] of [
    ['open', 'approved', 'open@example.com'],
    ['closed', 'closed', 'closed@example.com'],
    ['suspended', 'suspended', 'suspended@example.com'],
    // One mailbox for a parent and a child whose account was closed.
    ['child', 'closed', 'family@example.com'],
    ['parent', 'approved', 'Family@example.com'],
  ]) {
    kvStore.set(`user_profile:${userId}:personal_info`, { userId, accountStatus, email });
  }
});

it('are not subscribed when clients are synced to the newsletter', async () => {
  expect(await reconcileClientsToSubscribers()).toMatchObject({ added: 2, totalClients: 2 });
  const subscribed = [...kvStore.keys()].filter((key) => key.startsWith('newsletter:'));
  expect(subscribed.sort()).toEqual(REACHABLE.map((email) => `newsletter:${email}`));
});

describe('with a subscription that is still active', () => {
  beforeEach(() => {
    for (const email of [...REACHABLE, 'closed@example.com', 'suspended@example.com']) {
      kvStore.set(`newsletter:${email}`, { email, confirmed: true, active: true });
    }
  });

  it('are left out of a newsletter and of the number the sender sees', async () => {
    const { items } = await resolveAudience([SUBSCRIBER_LIST_ID]);
    expect(items.map(({ email }) => email).sort()).toEqual(REACHABLE);
    expect((await listAudienceLists())[0].memberCount).toBe(2);
  });

  it('are left out of an article email', async () => {
    const recipients = await collectArticleNotificationRecipients();
    expect(recipients.map(({ email }) => email)).toEqual(REACHABLE);
  });
});
