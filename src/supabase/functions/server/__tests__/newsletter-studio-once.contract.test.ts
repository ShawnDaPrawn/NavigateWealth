/** A newsletter goes to each person once, and not at all to those who said stop. */
import { beforeEach, expect, it, vi } from 'vitest';

const sendEmail = vi.hoisted(() => vi.fn(async (_message: { to: string }) => true));
const listGroupDeliveries = vi.hoisted(() => vi.fn(async () => [] as unknown[]));
const listSubscribers = vi.hoisted(() => vi.fn(async () => [] as unknown[]));
vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../email-service.ts', () => ({
  sendEmail,
  createEmailTemplate: (content: string) => content,
  createPlainTextEmail: (content: string) => content,
  getFooterSettings: async () => ({}),
}));
vi.mock('../email-delivery-log.ts', () => ({ listGroupDeliveries }));
vi.mock('../communication-repo.ts', () => ({ getGroupById: vi.fn(), getGroups: vi.fn() }));
vi.mock('../communication-messaging.ts', () => ({ getAllClients: vi.fn(async () => []) }));
vi.mock('../newsletter-service.ts', () => ({
  listSubscribers,
  getStats: vi.fn(async () => ({})),
}));
vi.mock('../newsletter-group-service.ts', () => ({ removeNewsletterSubscriber: vi.fn() }));
vi.mock('../newsletter-intake-service.ts', () => ({ sweepNewsletterIntake: vi.fn() }));
vi.mock('../newsletter-studio-storage.ts', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  downloadNewsletterPdf: async () => new TextEncoder().encode('%PDF-1.4'),
}));
vi.mock('../publications-notification-state.ts', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  sleep: async () => undefined,
}));

import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { processNewsletterCampaigns } from '../newsletter-studio-processor.ts';
import { cancelCampaign } from '../newsletter-studio-service.ts';

const LONG_AGO = '2026-01-01T00:00:00.000Z';
const recipientKey = (campaign: string) => `nlstudio:recipient:${campaign}:token-${campaign}`;

function queue(id: string, createdAt: string) {
  kvStore.set(`nlstudio:campaign:${id}`, {
    id,
    title: `Issue ${id}`,
    description: 'What is inside.',
    status: 'queued',
    listIds: ['l'],
    pdf: { storagePath: `${id}/one.pdf`, fileName: 'one.pdf', sizeBytes: 8, uploadedAt: LONG_AGO },
    publishToWebsite: false,
    createdAt,
    updatedAt: createdAt,
  });
  kvStore.set(`nlstudio:audience:${id}`, {
    campaignId: id,
    items: [{ email: `${id}@example.com`, firstName: 'Test', token: `token-${id}` }],
  });
}
const status = (id: string) =>
  (kvStore.get(`nlstudio:campaign:${id}`) as { status: string }).status;
const recipients = () => sendEmail.mock.calls.map(([message]) => message.to);

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  sendEmail.mockImplementation(async () => true);
  listGroupDeliveries.mockResolvedValue([]);
});

it('does not send a newsletter that was cancelled while an earlier one was going out', async () => {
  queue('first', '2026-12-01T08:00:00.000Z');
  queue('second', '2026-12-01T09:00:00.000Z');
  sendEmail.mockImplementationOnce(async () => {
    await cancelCampaign('second');
    return true;
  });
  await processNewsletterCampaigns();
  expect(recipients()).toEqual(['first@example.com']);
  expect(status('second')).toBe('cancelled');
});

it('sends once when only the note that it was sent could not be stored', async () => {
  queue('first', '2026-12-01T08:00:00.000Z');
  const put = vi.mocked(kv.set).getMockImplementation()!;
  let refused = 0;
  vi.mocked(kv.set).mockImplementation(async (key, value) => {
    if (value?.deliveryStatus === 'sent' && refused++ === 0) throw new Error('connection reset');
    return put(key, value);
  });
  await processNewsletterCampaigns();
  vi.mocked(kv.set).mockImplementation(put);
  expect(recipients()).toEqual(['first@example.com']);
  expect(kvStore.get(recipientKey('first'))).toMatchObject({ deliveryStatus: 'sent' });
  expect(status('first')).toBe('finished');
});

it('asks the email log before it sends again after a run that was cut off', async () => {
  const mark = { deliveryStatus: 'sending', attemptCount: 1, lastAttemptedAt: LONG_AGO };
  for (const id of ['first', 'second']) {
    queue(id, '2026-12-01T08:00:00.000Z');
    const person = { campaignId: id, token: `token-${id}`, email: `${id}@example.com` };
    kvStore.set(recipientKey(id), { ...person, ...mark });
  }
  listGroupDeliveries.mockResolvedValue([
    { recipient: 'first@example.com', status: 'sent', createdAt: LONG_AGO },
    { recipient: 'second@example.com', status: 'failed', createdAt: LONG_AGO },
  ]);
  await processNewsletterCampaigns();
  expect(recipients()).toEqual(['second@example.com']);
  expect(kvStore.get(recipientKey('first'))).toMatchObject({
    deliveryStatus: 'sent',
    sentAt: LONG_AGO,
  });
});

it('sends nothing while the list of people who opted out cannot be read', async () => {
  queue('first', '2026-12-01T08:00:00.000Z');
  listSubscribers.mockRejectedValueOnce(new Error('connection reset'));
  await processNewsletterCampaigns().catch(() => undefined);
  expect(recipients()).toEqual([]);
  expect(status('first')).toBe('queued');

  listSubscribers.mockResolvedValueOnce([{ email: 'first@example.com', active: false }]);
  await processNewsletterCampaigns();
  expect(recipients()).toEqual([]);
  expect(kvStore.get(recipientKey('first'))).toMatchObject({ deliveryStatus: 'failed_terminal' });
});
