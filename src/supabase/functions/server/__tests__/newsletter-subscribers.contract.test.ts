// @vitest-environment node
/**
 * Signing up for the newsletter, opting out of it, and the admin's subscriber
 * list. The routes, the subscriber rules and the request limits are real; the
 * store, the emails, the contact group and the audit log are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';

const outside = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return {
    sendEmail: vi.fn(),
    audit: vi.fn(),
    group: {
      addNewsletterSubscriber: vi.fn(),
      addNewsletterSubscribersBulk: vi.fn(),
      removeNewsletterSubscriber: vi.fn(),
      updateNewsletterSubscriberContact: vi.fn(),
      backfillLegacyNewsletterSubscribersToGroup: vi.fn(),
    },
  };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(['admin'], 'ADMIN'),
}));
vi.mock('../newsletter-group-service.ts', () => outside.group);
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: outside.audit } }));
vi.mock('../email-service.ts', () => ({
  sendEmail: outside.sendEmail,
  createEmailTemplate: (html: string) => html,
  createPlainTextEmail: (text: string) => text,
  getFooterSettings: async () => ({}),
}));

import newsletter from '../newsletter.ts';
import * as kv from '../kv_store.tsx';

type Json = Record<string, unknown>;
const reader = 'thandi@example.com';
const record = (email = reader) => kvStore.get(`newsletter:${email}`) as Json;
const optedOut = { email: reader, confirmed: true, active: false, unsubscribedAt: '2026-05-01' };
const active = { email: reader, confirmed: true, active: true, subscribedAt: '2026-04-01' };

const subscribe = (email: string, ip = '203.0.113.7') =>
  newsletter.request('/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify({ email }),
  });
const confirm = (email = reader, token: unknown = record(email)?.confirmToken) =>
  newsletter.request(`/confirm?email=${encodeURIComponent(email)}&token=${String(token)}`);
const admin = (path: string, body?: unknown, as = 'admin') =>
  request(newsletter, `/admin/${path}`, { method: body ? 'POST' : 'GET', body, as });
const adminJson = async (path: string, body?: unknown) =>
  (await (await admin(path, body)).json()) as Json;
const emailsTo = (address: string) =>
  outside.sendEmail.mock.calls
    .map(([email]) => email as Json)
    .filter((email) => email.to === address);

beforeEach(() => {
  vi.resetAllMocks();
  outside.sendEmail.mockResolvedValue(true);
  outside.audit.mockResolvedValue(undefined);
  outside.group.backfillLegacyNewsletterSubscribersToGroup.mockResolvedValue({
    subscriberCount: 0,
  });
  vi.mocked(kv.get).mockImplementation(async (key) => structuredClone(kvStore.get(key) ?? null));
  vi.mocked(kv.set).mockImplementation(async (key, value) => {
    kvStore.set(key, JSON.parse(JSON.stringify(value)));
  });
  vi.mocked(kv.del).mockImplementation(async (key) => void kvStore.delete(key));
  vi.mocked(kv.getByPrefix).mockImplementation(async (prefix) =>
    [...kvStore].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value),
  );
  kvStore.clear();
});
afterEach(() => vi.useRealTimers());

describe('signing up on the website', () => {
  it('stops one address being emailed again and again', async () => {
    const statuses = [];
    for (let n = 0; n < 6; n++) statuses.push((await subscribe(reader, `203.0.113.${n}`)).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect(emailsTo(reader)).toHaveLength(5);
  });

  it('stops one connection signing up address after address, and nobody else', async () => {
    for (let n = 0; n < 15; n++) {
      expect((await subscribe(`reader-${n}@example.com`)).status).toBe(200);
    }
    const refused = await subscribe('reader-15@example.com');
    expect(refused.status).toBe(429);
    expect(((await refused.json()) as Json).error).toContain('try again in an hour');
    expect(record('reader-15@example.com')).toBeUndefined();
    expect((await subscribe('reader-15@example.com', '203.0.113.8')).status).toBe(200);
  });

  it('is finished by the link in the email', async () => {
    await subscribe(reader);
    expect(record()).toMatchObject({ confirmed: false, active: false });
    expect(outside.group.addNewsletterSubscriber).not.toHaveBeenCalled();
    expect((await confirm()).status).toBe(200);
    expect(record()).toMatchObject({ confirmed: true, active: true });
    expect(outside.group.addNewsletterSubscriber).toHaveBeenCalledExactlyOnceWith(reader);
    expect(await (await confirm()).json()).toMatchObject({ alreadyConfirmed: true });
    expect(emailsTo(reader).map((email) => email.kind)).toEqual([
      'newsletter_confirm',
      'newsletter_welcome',
    ]);
  });

  it('offers a way out in the welcome email that really works', async () => {
    await subscribe(reader);
    await confirm();
    const { headers } = emailsTo(reader)[1] as { headers: Record<string, string> };
    expect(headers['List-Unsubscribe']).toContain('mailto:unsubscribe@navigatewealth.co');
    // One-click has a mail provider POST to the link itself. This one is a page
    // that needs a browser, so the reader would be told they were unsubscribed
    // while nothing was recorded.
    expect(headers).not.toHaveProperty('List-Unsubscribe-Post');
  });

  it('stands when the welcome email fails', async () => {
    await subscribe(reader);
    outside.sendEmail.mockRejectedValue(new Error('offline'));
    expect((await confirm()).status).toBe(200);
    expect(record()).toMatchObject({ confirmed: true, active: true });
  });

  it('refuses a link that is incomplete, unknown, wrong or older than 48 hours', async () => {
    expect((await newsletter.request('/confirm?email=thandi@example.com')).status).toBe(400);
    expect((await confirm('nobody@example.com', 'any')).status).toBe(404);
    await subscribe(reader);
    expect((await confirm(reader, 'wrong')).status).toBe(400);
    vi.useFakeTimers({ now: Date.now() + 49 * 60 * 60 * 1000, toFake: ['Date'] });
    expect(await (await confirm()).json()).toEqual({ error: 'Confirmation link expired' });
    expect(record()).toMatchObject({ confirmed: false, active: false });
  });

  it('does not claim success when it cannot be saved', async () => {
    await subscribe(reader);
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('store offline'));
    expect((await confirm()).status).toBe(500);
    expect(outside.group.addNewsletterSubscriber).not.toHaveBeenCalled();
  });
});

describe('somebody who opted out', () => {
  beforeEach(() => void kvStore.set(`newsletter:${reader}`, optedOut));

  it('stays out when a stranger types their address and a list with it is uploaded', async () => {
    await subscribe(reader);
    await subscribe(reader);
    const result = await adminJson('bulk', { subscribers: [{ email: reader }] });
    expect(result).toMatchObject({ added: 0, errors: [expect.stringContaining('unsubscribed')] });
    expect(record()).toMatchObject({ active: false, unsubscribedAt: optedOut.unsubscribedAt });
    expect(outside.group.addNewsletterSubscribersBulk).not.toHaveBeenCalled();
  });

  it('is back once they confirm, with no trace of the opt-out', async () => {
    await subscribe(reader);
    await confirm();
    expect(record()).toMatchObject({ confirmed: true, active: true });
    expect(await adminJson('subscribers')).toMatchObject({
      subscribers: [{ email: reader, active: true, unsubscribedAt: null, removedBy: null }],
    });
  });

  it('can be re-subscribed by an admin, once', async () => {
    expect(await adminJson('resubscribe', { email: 'Thandi@Example.com ' })).toMatchObject({
      success: true,
      alreadyActive: false,
    });
    expect(record()).toMatchObject({ active: true, unsubscribedAt: null });
    expect(await adminJson('resubscribe', { email: reader })).toMatchObject({
      alreadyActive: true,
    });
    expect(outside.group.addNewsletterSubscriber).toHaveBeenCalledOnce();
  });

  it('is shown as a subscriber again when an admin adds them by hand', async () => {
    expect(await adminJson('add', { email: reader })).toMatchObject({
      alreadySubscribed: false,
      subscriber: { active: true, unsubscribedAt: null, removedBy: null },
    });
  });
});

describe('the admin’s subscriber list', () => {
  it.each([
    ['GET', 'subscribers'],
    ['GET', 'stats'],
    ['POST', 'add'],
    ['POST', 'bulk'],
    ['POST', 'remove'],
    ['POST', 'resubscribe'],
    ['POST', 'update'],
    ['POST', 'backfill-group'],
    ['POST', 'reconcile-clients'],
  ])('is closed to everyone else: %s %s', async (method, path) => {
    kvStore.set(`newsletter:${reader}`, active);
    const body = method === 'POST' ? { email: reader } : undefined;
    expect((await admin(path, body, 'client')).status).toBe(403);
    expect(
      (await request(newsletter, `/admin/${path}`, { method, body, auth: false })).status,
    ).toBe(401);
    expect(record()).toEqual(active);
  });

  it('adds a person once and shows them, newest first', async () => {
    kvStore.set('newsletter:old@example.com', { ...active, email: 'old@example.com' });
    const added = await adminJson('add', {
      email: 'Sam@Example.com',
      firstName: 'Sam',
      surname: 'Lee',
    });
    expect(added).toMatchObject({ success: true, alreadySubscribed: false });
    expect(await adminJson('add', { email: 'sam@example.com' })).toMatchObject({
      alreadySubscribed: true,
    });
    expect(await adminJson('subscribers')).toMatchObject({
      total: 2,
      subscribers: [{ email: 'sam@example.com', name: 'Sam Lee' }, { email: 'old@example.com' }],
    });
  });

  it('uploads a list, skipping who is on it already and naming what is not an address', async () => {
    kvStore.set(`newsletter:${reader}`, active);
    const subscribers = [{ email: reader }, { email: 'new@example.com', name: 'New Reader' }, {}];
    expect(await adminJson('bulk', { subscribers })).toMatchObject({
      success: true,
      added: 1,
      skipped: 1,
      errors: ['Invalid email: (empty)'],
    });
    expect(outside.group.addNewsletterSubscribersBulk).toHaveBeenCalledExactlyOnceWith([
      { email: 'new@example.com', name: 'New Reader' },
    ]);
  });

  it('takes a person off, and corrects their details under a new address', async () => {
    kvStore.set(`newsletter:${reader}`, active);
    const change = { currentEmail: reader, email: 'thandi.new@example.com', firstName: 'Thandi' };
    expect(await adminJson('update', change)).toMatchObject({
      success: true,
      subscriber: { email: 'thandi.new@example.com', active: true },
    });
    expect(record()).toBeUndefined();
    await admin('remove', { email: 'thandi.new@example.com' });
    expect(record('thandi.new@example.com')).toMatchObject({ active: false, removedBy: 'admin' });
    expect(outside.group.removeNewsletterSubscriber).toHaveBeenCalledWith('thandi.new@example.com');
  });

  it.each(['add', 'bulk', 'remove', 'resubscribe', 'update'])(
    'says what is wrong with an empty form on %s',
    async (path) => {
      const res = await admin(path, {});
      expect(res.status).toBe(400);
      expect(((await res.json()) as Json).error).toBe('Validation failed');
      expect(kvStore.size).toBe(0);
    },
  );

  it('records who changed the list without naming the subscriber', async () => {
    await admin('add', { email: reader });
    await admin('remove', { email: reader });
    await admin('resubscribe', { email: reader });
    await admin('update', { currentEmail: reader, email: reader, firstName: 'Thandi' });
    expect(outside.audit.mock.calls.map(([entry]) => (entry as Json).action)).toEqual([
      'newsletter_subscriber_added',
      'newsletter_subscriber_removed',
      'newsletter_subscriber_resubscribed',
      'newsletter_subscriber_updated',
    ]);
    for (const [entry] of outside.audit.mock.calls) {
      expect(entry).toMatchObject({ actorId: 'test-user' });
      expect(JSON.stringify(entry)).not.toContain(reader);
    }
  });

  it('counts subscribers even while the contact group cannot be refreshed', async () => {
    outside.group.backfillLegacyNewsletterSubscribersToGroup.mockRejectedValue(
      new Error('offline'),
    );
    kvStore.set(`newsletter:${reader}`, active);
    kvStore.set('newsletter:out@example.com', { ...optedOut, email: 'out@example.com' });
    expect(await adminJson('stats')).toMatchObject({
      success: true,
      data: { totalSubscribers: 2, activeSubscribers: 1 },
    });
    expect(await adminJson('subscribers')).toMatchObject({ total: 2 });
  });

  it('adds clients who are missing, and leaves alone those who opted out or left', async () => {
    kvStore.set(`newsletter:${reader}`, optedOut);
    const client = (id: string, details: Json) =>
      kvStore.set(`user_profile:${id}:personal_info`, details);
    client('1', { email: reader, firstName: 'Thandi' });
    client('2', { email: 'client@example.com', firstName: 'Sam', lastName: 'Lee' });
    client('3', { email: 'left@example.com', accountStatus: 'closed' });
    expect(await adminJson('reconcile-clients', { run: true })).toMatchObject({
      success: true,
      added: 1,
      skippedUnsubscribed: 1,
    });
    expect(record('client@example.com')).toMatchObject({ active: true, firstName: 'Sam' });
    expect(record()).toEqual(optedOut);
    expect(record('left@example.com')).toBeUndefined();
  });

  it('says how many older subscribers were copied into the contact group', async () => {
    outside.group.backfillLegacyNewsletterSubscribersToGroup.mockResolvedValue({
      subscriberCount: 4,
    });
    expect((await adminJson('backfill-group', { run: true })).message).toContain('4 legacy');
    outside.group.backfillLegacyNewsletterSubscribersToGroup.mockResolvedValue({
      subscriberCount: 0,
    });
    expect((await adminJson('backfill-group', { run: true })).message).toContain(
      'already completed',
    );
  });
});
