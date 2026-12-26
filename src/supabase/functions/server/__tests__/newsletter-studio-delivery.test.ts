/** Delivery races and fault recovery with a real lease and in-memory repositories. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno: unknown }).Deno = { env: { get: () => 'test' } };
});
const stubs = vi.hoisted(() => ({
  send: vi.fn(async (_data: { to: string }) => true),
  list: vi.fn(async () => [] as { email: string; active: boolean }[]),
  history: vi.fn(async () => [] as { recipient: string; status: string; createdAt: string }[]),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../newsletter-service.ts', () => ({ listSubscribers: stubs.list }));
vi.mock('../email-delivery-log.ts', () => ({ listGroupDeliveries: stubs.history }));
vi.mock('../email-service.ts', () => ({
  sendEmail: stubs.send,
  getFooterSettings: async () => ({}),
}));
vi.mock('../newsletter-studio-render.ts', () => ({
  renderNewsletterEmail: () => ({ html: '', text: '' }),
  buildReadUrl: () => '',
  buildCampaignEmailHeaders: () => ({}),
  NEWSLETTER_FROM_EMAIL: 'from@example.test',
  NEWSLETTER_DEFAULT_FROM_NAME: 'News',
  NEWSLETTER_REPLY_TO: 'from@example.test',
}));
vi.mock('../newsletter-studio-storage.ts', () => ({
  downloadNewsletterPdf: async () => new TextEncoder().encode('%PDF-1.4'),
  encodePdfBase64: () => 'cGRm',
}));
vi.mock('../newsletter-intake-service.ts', () => ({}));
vi.mock('../communication-repo.ts', () => ({}));
vi.mock('../communication-messaging.ts', () => ({}));
vi.mock('../newsletter-group-service.ts', () => ({}));
vi.mock('../publications-notification-state.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  sleep: async () => undefined,
}));

import { kvStore } from './helpers/contract-harness.ts';
import { acquireCampaignLease } from '../newsletter-studio-lease.ts';
import { cancelCampaign } from '../newsletter-studio-service.ts';
import { MAX_TOTAL_ATTEMPTS, processNewsletterCampaigns } from '../newsletter-studio-processor.ts';
import {
  newsletterCampaigns,
  newsletterRecipients,
} from '../repositories/newsletter-studio-repository.ts';

const address = (i: number) => `member${i}@example.test`;
const campaignId = 'issue';
const receiptId = 'issue:0';
const receiptKey = 'nlstudio:recipient:' + receiptId;

function queue(count = 1) {
  const timestamp = '2026-02-01T11:00:00.000Z';
  kvStore.set('nlstudio:campaign:issue', {
    id: campaignId,
    title: 'Quarterly review',
    description: 'Summary',
    status: 'queued',
    publishToWebsite: false,
    pdf: { storagePath: 'issue/one.pdf', fileName: 'one.pdf' },
    createdAt: timestamp,
    updatedAt: timestamp,
    recipientCount: count,
    sentCount: 0,
    failedCount: 0,
    processedCount: 0,
    lockId: null,
    lockExpiresAt: null,
  });
  kvStore.set('nlstudio:audience:issue', {
    campaignId,
    items: Array.from({ length: count }, (_, i) => ({
      email: address(i),
      token: String(i),
      firstName: 'Reader',
      name: 'Reader',
    })),
  });
}

beforeEach(() => {
  kvStore.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  stubs.list.mockResolvedValue([]);
  stubs.history.mockResolvedValue([]);
  queue();
});

it('checks again when a recipient withdraws before their batch', async () => {
  queue(21);
  stubs.send.mockImplementationOnce(async () => {
    stubs.list.mockResolvedValue([{ email: address(20), active: false }]);
    return true;
  });
  expect(await processNewsletterCampaigns()).toMatchObject({ sent: 20, failed: 1 });
  expect(stubs.send.mock.calls.map(([data]) => data.to)).not.toContain(address(20));
});

it('keeps the queue retryable and reports an error when the opt-out scan fails', async () => {
  stubs.list.mockRejectedValueOnce(new Error('unavailable'));
  const result = await processNewsletterCampaigns();
  expect(result.errors.join(' ')).toMatch(/opt-outs/);
  expect(await newsletterCampaigns.get(campaignId)).toMatchObject({
    status: 'queued',
    lockId: null,
  });
  expect(stubs.send).not.toHaveBeenCalled();
  expect(await newsletterRecipients.get(receiptId)).toBeNull();
  expect((await processNewsletterCampaigns()).sent).toBe(1);
});

it('checks an address missing from a partial subscriber scan', async () => {
  kvStore.set('newsletter:' + address(0), { email: address(0), active: false });
  expect(await processNewsletterCampaigns()).toMatchObject({ sent: 0, failed: 1 });
  expect(stubs.send).not.toHaveBeenCalled();
});

it('keeps the first batch counters when consent cannot be checked for the second batch', async () => {
  queue(21);
  stubs.list.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('timeout'));
  const first = await processNewsletterCampaigns();
  expect(first.sent).toBe(20);
  expect(first.errors.join(' ')).toMatch(/opt-outs/);
  expect(await newsletterCampaigns.get(campaignId)).toMatchObject({
    status: 'queued',
    sentCount: 20,
  });
  stubs.list.mockResolvedValue([{ email: address(20), active: false }]);
  expect(await processNewsletterCampaigns()).toMatchObject({ sent: 0, failed: 1 });
  expect(stubs.send).toHaveBeenCalledTimes(20);
});

it('respects cancellation during the consent scan', async () => {
  stubs.list.mockImplementationOnce(async () => {
    await cancelCampaign(campaignId);
    return [];
  });
  await processNewsletterCampaigns();
  expect(stubs.send).not.toHaveBeenCalled();
  expect(await newsletterCampaigns.get(campaignId)).toMatchObject({
    status: 'cancelled',
    lockId: null,
  });
});

it('a cancellation between the lease read and write defeats the stale claim', async () => {
  const before = (await newsletterCampaigns.get(campaignId))!;
  const putIf = newsletterCampaigns.putIf;
  vi.spyOn(newsletterCampaigns, 'putIf').mockImplementationOnce(async (...args) => {
    await cancelCampaign(campaignId);
    return putIf(...args);
  });
  expect(await acquireCampaignLease(before)).toBeNull();
  expect(await newsletterCampaigns.get(campaignId)).toMatchObject({ status: 'cancelled' });
});

it('retries the receipt only when storage fails after acceptance', async () => {
  const put = newsletterRecipients.put;
  let failed = false;
  vi.spyOn(newsletterRecipients, 'put').mockImplementation(async (id, record) => {
    if (!failed && record.deliveryStatus === 'sent') {
      failed = true;
      throw new Error('temporarily offline');
    }
    return put(id, record);
  });
  const result = await processNewsletterCampaigns();
  expect(failed).toBe(true);
  expect(result.sent).toBe(1);
  expect(stubs.send).toHaveBeenCalledTimes(1);
  expect(await newsletterRecipients.get(receiptId)).toMatchObject({
    deliveryStatus: 'sent',
    attemptCount: 1,
  });
});

it('recovers an accepted message after all receipt writes fail, without resending', async () => {
  const put = newsletterRecipients.put;
  const write = vi.spyOn(newsletterRecipients, 'put').mockImplementation(async (id, record) => {
    if (record.deliveryStatus === 'sent') throw new Error('storage unavailable');
    return put(id, record);
  });
  expect((await processNewsletterCampaigns()).errors.join(' ')).toMatch(/receipt/);
  write.mockRestore();
  const saved = await newsletterRecipients.get(receiptId);
  expect(saved?.deliveryStatus).toBe('sending');
  kvStore.set(receiptKey, { ...saved, lastAttemptedAt: '2025-01-01T10:00:00.000Z' });
  stubs.history.mockResolvedValue([
    { recipient: address(0), status: 'sent', createdAt: '2025-01-01T10:00:01.000Z' },
  ]);
  await processNewsletterCampaigns();
  expect(await newsletterCampaigns.get(campaignId)).toMatchObject({
    status: 'finished',
    sentCount: 1,
  });
  expect(stubs.send).toHaveBeenCalledTimes(1);
});

it.each(['accepted', 'rejected', 'unknown'])(
  'reconciles an interrupted %s delivery before any further send',
  async (outcome) => {
    const createdAt = '2025-01-01T10:00:01.000Z';
    kvStore.set(receiptKey, {
      email: address(0),
      campaignId,
      token: '0',
      deliveryStatus: 'sending',
      lastAttemptedAt: '2025-01-01T10:00:00.000Z',
      attemptCount: 1,
    });
    if (outcome !== 'unknown')
      stubs.history.mockResolvedValue([
        { recipient: address(0), status: outcome === 'accepted' ? 'sent' : 'failed', createdAt },
      ]);
    await processNewsletterCampaigns();
    expect(stubs.history).toHaveBeenCalledWith('newsletter:issue');
    expect(stubs.send).toHaveBeenCalledTimes(outcome === 'rejected' ? 1 : 0);
    const receipt = await newsletterRecipients.get(receiptId);
    expect(receipt?.deliveryStatus).toBe(outcome === 'unknown' ? 'failed_terminal' : 'sent');
    if (outcome === 'accepted') expect(receipt?.sentAt).toBe(createdAt);
  },
);

it('never treats a failure before an accepted retry as proof the retry failed', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2026-02-01T12:00:00.000Z'));
    stubs.send.mockImplementationOnce(async () => {
      // The first request fails. Storage goes down before the second request
      // succeeds, so only the first outcome makes it into the delivery log.
      stubs.history.mockResolvedValue([
        { recipient: address(0), status: 'failed', createdAt: new Date().toISOString() },
      ]);
      vi.setSystemTime(Date.now() + 750);
      throw new Error('temporary rejection');
    });
    const put = newsletterRecipients.put;
    const write = vi.spyOn(newsletterRecipients, 'put').mockImplementation(async (id, record) => {
      if (record.deliveryStatus === 'sent') throw new Error('storage unavailable');
      return put(id, record);
    });
    expect((await processNewsletterCampaigns()).errors.join(' ')).toMatch(/receipt/);
    write.mockRestore();
    expect(stubs.send).toHaveBeenCalledTimes(2);
    expect(await newsletterRecipients.get(receiptId)).toMatchObject({
      deliveryStatus: 'sending',
      attemptCount: 1,
    });
    vi.setSystemTime(Date.now() + 61_000);
    await processNewsletterCampaigns();
    expect(stubs.send).toHaveBeenCalledTimes(2);
    expect(await newsletterRecipients.get(receiptId)).toMatchObject({
      deliveryStatus: 'failed_terminal',
      deliveryError: expect.stringMatching(/could not be verified/),
    });
  } finally {
    vi.useRealTimers();
  }
});

it('does not start a sixth attempt after an interrupted final rejection', async () => {
  kvStore.set(receiptKey, {
    email: address(0),
    campaignId,
    token: '0',
    deliveryStatus: 'sending',
    lastAttemptedAt: '2025-01-01T10:00:00.000Z',
    attemptCount: MAX_TOTAL_ATTEMPTS,
  });
  stubs.history.mockResolvedValue([
    { recipient: address(0), status: 'failed', createdAt: '2025-01-01T10:00:01.000Z' },
  ]);
  expect(await processNewsletterCampaigns()).toMatchObject({ sent: 0, failed: 1 });
  expect(stubs.send).not.toHaveBeenCalled();
  expect(await newsletterRecipients.get(receiptId)).toMatchObject({
    deliveryStatus: 'failed_terminal',
    attemptCount: MAX_TOTAL_ATTEMPTS,
  });
});
