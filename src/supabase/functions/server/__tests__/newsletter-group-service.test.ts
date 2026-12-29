import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import {
  addNewsletterSubscriber,
  addNewsletterSubscribersBulk,
  backfillLegacyNewsletterSubscribersToGroup,
  getNewsletterGroupBackfillState,
  removeNewsletterSubscriber,
  updateNewsletterSubscriberContact,
} from '../newsletter-group-service.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const groupKey = 'communication:groups:sys_newsletter_contacts';
const email = 'sam@example.com';

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
});

describe('newsletter contact membership', () => {
  it('creates the system group only for actual subscribers and ignores repeated confirmations', async () => {
    await addNewsletterSubscribersBulk([]);
    await removeNewsletterSubscriber(email);
    await updateNewsletterSubscriberContact(' ', email, 'Sam');
    expect(kvStore.size).toBe(0);
    await addNewsletterSubscriber(email, 'Sam');
    await addNewsletterSubscriber(email.toUpperCase(), 'Duplicate');
    expect(kvStore.get(groupKey)).toMatchObject({
      type: 'system',
      name: 'Newsletter Contacts',
      clientCount: 1,
      clientIds: [],
      externalContacts: [
        { email, name: 'Sam', source: 'newsletter', subscribedAt: expect.any(String) },
      ],
    });
  });

  it.each([
    { userId: 'member', email },
    { id: 'member', personalInformation: { email } },
    { userId: 'member', contactDetails: { email } },
  ])('resolves the client and removes only that client for profile %j', async (profile) => {
    kvStore.set('user_profile:member:personal_info', profile);
    await addNewsletterSubscriber(email.toUpperCase());
    await addNewsletterSubscriber(email);
    await addNewsletterSubscriber('guest@example.com');
    expect(kvStore.get(groupKey)).toMatchObject({
      clientIds: ['member'],
      externalContacts: [{ email: 'guest@example.com' }],
      clientCount: 2,
    });
    await removeNewsletterSubscriber(email.toUpperCase());
    expect(kvStore.get(groupKey)).toMatchObject({
      clientIds: [],
      externalContacts: [{ email: 'guest@example.com' }],
      clientCount: 1,
    });
  });

  it('counts somebody who subscribed before becoming a client once, also when stored twice', async () => {
    await addNewsletterSubscriber(email, 'Sam');
    kvStore.set('user_profile:member:personal_info', { userId: 'member', email });
    await addNewsletterSubscriber(email, 'Sam');
    const once = { clientIds: ['member'], externalContacts: [], clientCount: 1 };
    expect(kvStore.get(groupKey)).toMatchObject(once);

    kvStore.set(groupKey, {
      ...(kvStore.get(groupKey) as object),
      externalContacts: [{ email, name: 'Sam' }],
      clientCount: 2,
    });
    await addNewsletterSubscriber('guest@example.com');
    expect(kvStore.get(groupKey)).toMatchObject({
      clientIds: ['member'],
      externalContacts: [{ email: 'guest@example.com' }],
      clientCount: 2,
    });
  });

  it('keeps whoever subscribes while another subscriber is being looked up', async () => {
    let clientsRead = (_profiles: unknown[]) => {};
    vi.mocked(kv.getByPrefix).mockImplementationOnce(
      () => new Promise((resolve) => (clientsRead = resolve as typeof clientsRead)),
    );
    const slow = addNewsletterSubscriber('slow@example.com');
    await addNewsletterSubscriber('quick@example.com');
    clientsRead([]);
    await slow;
    expect(kvStore.get(groupKey)).toMatchObject({
      externalContacts: [{ email: 'quick@example.com' }, { email: 'slow@example.com' }],
      clientCount: 2,
    });
  });

  it('takes everybody on an address out when it is unsubscribed', async () => {
    kvStore.set('user_profile:child:personal_info', { userId: 'child', email });
    kvStore.set('user_profile:parent:personal_info', { userId: 'parent', email });
    kvStore.set('user_profile:other:personal_info', { userId: 'other', email: 'o@example.com' });
    kvStore.set(groupKey, {
      clientIds: ['child', 'other', 'parent'],
      externalContacts: [{ email }, { email: 'O@example.com' }],
      clientCount: 5,
    });
    await removeNewsletterSubscriber(email);
    expect(kvStore.get(groupKey)).toMatchObject({
      clientIds: ['other'],
      externalContacts: [],
      clientCount: 1,
    });
  });

  it('normalizes changes of name and email and reclassifies the replacement as a client', async () => {
    await updateNewsletterSubscriberContact(email, email, ' Sam ');
    await updateNewsletterSubscriberContact('second@example.com', 'second@example.com', 'Lee');
    await updateNewsletterSubscriberContact(email, ' SAM@example.com ', ' Samantha ');
    expect(kvStore.get(groupKey)).toMatchObject({
      clientCount: 2,
      externalContacts: [{ email, name: 'Samantha', source: 'newsletter' }, { name: 'Lee' }],
    });
    kvStore.set('user_profile:client:personal_info', {
      userId: 'client',
      email: 'new@example.com',
    });
    await updateNewsletterSubscriberContact(email, ' NEW@example.com ');
    expect(kvStore.get(groupKey)).toMatchObject({
      clientCount: 2,
      clientIds: ['client'],
      externalContacts: [{ email: 'second@example.com', name: 'Lee' }],
    });
  });

  it('scans profiles once per bulk import and skips writes on replay', async () => {
    kvStore.set('user_profile:1:personal_info', { id: '1', personalInformation: { email } });
    kvStore.set('user_profile:2:personal_info', {
      userId: '2',
      contactDetails: { email: 'lee@example.com' },
    });
    kvStore.set('user_profile:3:personal_info', { userId: '3' });
    const entries = [
      { email },
      { email: email.toUpperCase() },
      { email: 'lee@example.com' },
      { email: 'Guest@example.com', name: 'Guest' },
      { email: 'guest@example.com' },
    ];
    await addNewsletterSubscribersBulk(entries);
    expect(kv.getByPrefix).toHaveBeenCalledExactlyOnceWith('user_profile:');
    expect(kvStore.get(groupKey)).toMatchObject({
      clientIds: ['1', '2'],
      clientCount: 3,
      externalContacts: [{ email: 'guest@example.com', name: 'Guest' }],
    });
    vi.mocked(kv.set).mockClear();
    await addNewsletterSubscribersBulk(entries);
    expect(kv.set).not.toHaveBeenCalled();
  });

  it('still maintains the external mailing list during a profile lookup outage', async () => {
    vi.mocked(kv.getByPrefix)
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'));
    await addNewsletterSubscriber(email);
    await addNewsletterSubscribersBulk([{ email: 'b@example.com' }]);
    expect(kvStore.get(groupKey)).toMatchObject({ clientCount: 2 });
    await removeNewsletterSubscriber(email);
    expect(kvStore.get(groupKey)).toMatchObject({
      clientCount: 1,
      externalContacts: [{ email: 'b@example.com' }],
    });
  });

  it('treats group availability as non-blocking for ordinary subscription changes', async () => {
    const unavailable = () =>
      vi.mocked(kv.get).mockRejectedValueOnce(new Error('store unavailable'));
    unavailable();
    await expect(addNewsletterSubscriber(email)).resolves.toBeUndefined();
    unavailable();
    await expect(addNewsletterSubscribersBulk([{ email }])).resolves.toBeUndefined();
    unavailable();
    await expect(removeNewsletterSubscriber(email)).resolves.toBeUndefined();
    unavailable();
    await expect(updateNewsletterSubscriberContact(email, email, 'Sam')).resolves.toBeUndefined();
    expect(kv.set).not.toHaveBeenCalled();
  });
});

describe('legacy newsletter migration', () => {
  it('pages past rejected rows, deduplicates across pages and leaves existing clients intact', async () => {
    kvStore.set(groupKey, {
      clientIds: ['client'],
      externalContacts: [{ email, name: 'Sam' }],
      clientCount: 2,
    });
    const record = { email: ' One@example.com ', name: ' One ', confirmed: true };
    kvStore.set('newsletter:000', record);
    kvStore.set('newsletter:001', {
      email: 'inactive@example.com',
      confirmed: true,
      active: false,
    });
    kvStore.set('newsletter:002', { email: email.toUpperCase(), confirmed: true });
    kvStore.set('newsletter:003', null);
    for (let i = 4; i < 200; i++) {
      kvStore.set('newsletter:' + String(i).padStart(3, '0'), {
        email: i + '@example.com',
        confirmed: false,
      });
    }
    kvStore.set('newsletter:200', { email: 'one@example.com', confirmed: true });
    kvStore.set('newsletter:201', { email: 'two@example.com', confirmed: true, active: true });
    const state = await backfillLegacyNewsletterSubscribersToGroup();
    expect(state).toMatchObject({ subscriberCount: 2, batchCount: 2 });
    expect(kvStore.get(groupKey)).toMatchObject({
      clientIds: ['client'],
      clientCount: 4,
      externalContacts: [
        { email, name: 'Sam' },
        { email: 'one@example.com', name: 'One', source: 'newsletter-legacy-backfill' },
        { email: 'two@example.com', source: 'newsletter-legacy-backfill' },
      ],
    });
    expect(kv.getByPrefix).not.toHaveBeenCalled();
    expect(await backfillLegacyNewsletterSubscribersToGroup()).toEqual(state);
    expect(kv.listByPrefix).toHaveBeenCalledTimes(2);
  });

  it('records an empty migration and leaves a failed one retryable', async () => {
    vi.mocked(kv.listByPrefix).mockRejectedValueOnce(new Error('timeout'));
    await expect(backfillLegacyNewsletterSubscribersToGroup()).rejects.toThrow('timeout');
    expect(await getNewsletterGroupBackfillState()).toBeNull();
    const result = await backfillLegacyNewsletterSubscribersToGroup();
    expect(result).toMatchObject({ subscriberCount: 0, batchCount: 0 });
    expect(await getNewsletterGroupBackfillState()).toEqual(result);
  });
});
