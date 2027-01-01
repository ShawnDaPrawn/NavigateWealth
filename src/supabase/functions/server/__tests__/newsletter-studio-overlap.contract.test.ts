/**
 * One newsletter, several writers: the sender notes its progress while an admin cancels it,
 * a colleague edits it, or both press Send. Whoever writes later must not undo what the other
 * did. The store, the sender and the service are real; email and file storage are stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
const sendEmail = vi.hoisted(() => vi.fn(async (_message: { to: string }) => true));
const files = vi.hoisted(() => ({ upload: vi.fn(), toWebsite: vi.fn(), remove: vi.fn() }));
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
vi.mock('../email-delivery-log.ts', () => ({ listGroupDeliveries: async () => [] }));
vi.mock('../communication-repo.ts', () => ({
  getGroups: async () => ({ data: [] }),
  getGroupById: async (id: string) => ({
    id,
    name: 'Readers',
    clientIds: [],
    externalContacts: ['ann', 'ben'].map((name) => ({ name, email: `${name}@example.com` })),
  }),
}));
vi.mock('../communication-messaging.ts', () => ({ getAllClients: async () => [] }));
vi.mock('../newsletter-service.ts', () => ({ listSubscribers: async () => [] }));
vi.mock('../newsletter-group-service.ts', () => ({ removeNewsletterSubscriber: vi.fn() }));
vi.mock('../newsletter-intake-service.ts', () => ({ sweepNewsletterIntake: vi.fn() }));
vi.mock('../newsletter-studio-storage.ts', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  downloadNewsletterPdf: async () => new TextEncoder().encode('%PDF-1.4'),
  storeNewsletterPdf: files.upload,
  publishNewsletterPdf: files.toWebsite,
  removeNewsletterPdf: files.remove,
  removeNewsletterPdfs: async () => undefined,
}));
vi.mock('../publications-notification-state.ts', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  sleep: async () => undefined,
}));

import { afterReading, kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { LEASE_HEARTBEAT_MS, withLeaseHeartbeat } from '../newsletter-studio-lease.ts';
import { processNewsletterCampaigns } from '../newsletter-studio-processor.ts';
import {
  attachCampaignPdf,
  cancelCampaign,
  deleteCampaign,
  publishCampaign,
  sendCampaignNow,
  updateCampaign,
} from '../newsletter-studio-service.ts';
import type { NewsletterCampaign } from '../newsletter-studio-types.ts';

const LONG_AGO = '2026-01-01T00:00:00.000Z';
const KEY = 'nlstudio:campaign:one';
const pdf = (name: string) => ({
  storagePath: `one/${name}`,
  fileName: name,
  sizeBytes: 8,
  uploadedAt: LONG_AGO,
});
const now = () => kvStore.get(KEY) as NewsletterCampaign;

function seed(status: NewsletterCampaign['status']) {
  kvStore.set(KEY, {
    id: 'one',
    title: 'Issue one',
    description: 'What is inside.',
    status,
    listIds: ['readers'],
    listNames: ['Readers'],
    pdf: pdf('first.pdf'),
    issueMonth: '2026-12',
    publishToWebsite: false,
    createdAt: LONG_AGO,
    updatedAt: LONG_AGO,
  });
  return now();
}

beforeEach(() => {
  kvStore.clear();
  vi.resetAllMocks();
  sendEmail.mockResolvedValue(true);
  files.upload.mockImplementation(async (file) => pdf(file.fileName));
  files.toWebsite.mockResolvedValue({ url: 'https://cdn.test/one.pdf', publicPath: 'one.pdf' });
});

describe('a newsletter that is going out', () => {
  beforeEach(() => {
    seed('queued');
    kvStore.set('nlstudio:audience:one', {
      campaignId: 'one',
      items: [{ email: 'ann@example.com', firstName: 'Ann', token: 'ann' }],
    });
  });

  it.each([1, 2])(
    'stays cancelled when that is pressed after reading %i, before the sender writes',
    async (reading) => {
      const press = async (left: number): Promise<void> =>
        afterReading(KEY, async () => {
          if (left > 1) return press(left - 1);
          // Time stamps hold milliseconds, and everything here happens within one.
          await new Promise((done) => setTimeout(done, 2));
          await cancelCampaign('one');
        });
      sendEmail.mockImplementationOnce(async () => {
        await press(reading);
        return true;
      });
      await processNewsletterCampaigns();
      expect(sendEmail).toHaveBeenCalledOnce();
      expect(now()).toMatchObject({ status: 'cancelled', lockId: null });
    },
  );

  it('stays deleted when it was cancelled and deleted', async () => {
    sendEmail.mockImplementationOnce(async () => {
      await cancelCampaign('one');
      await deleteCampaign('one');
      return true;
    });
    await processNewsletterCampaigns();
    expect(kvStore.has(KEY)).toBe(false);
  });

  it('stays cancelled when the sender says at that moment that it is still at work', async () => {
    vi.useFakeTimers();
    try {
      const held = { ...now(), status: 'sending' as const, lockId: 'worker' };
      kvStore.set(KEY, held);
      await withLeaseHeartbeat(held, async () => {
        await vi.advanceTimersByTimeAsync(LEASE_HEARTBEAT_MS);
        expect(Date.parse(now().lockExpiresAt!)).toBeGreaterThan(Date.now());

        await afterReading(KEY, () => cancelCampaign('one'));
        await vi.advanceTimersByTimeAsync(LEASE_HEARTBEAT_MS);
      });
      expect(now().status).toBe('cancelled');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a newsletter that is being prepared', () => {
  it('gets one audience when two people press Send, so nobody receives it twice', async () => {
    seed('draft');
    const answers = await Promise.all([sendCampaignNow('one'), sendCampaignNow('one')]);
    const audiences = vi.mocked(kv.set).mock.calls.filter(([key]) => key.includes('audience'));
    expect(audiences).toHaveLength(1);
    expect(answers.map((answer) => answer.status)).toContain('queued');
    expect(now()).toMatchObject({ status: 'queued', recipientCount: 2 });
  });

  it('does not take a PDF that arrives after it was sent, and does not keep the file', async () => {
    seed('draft');
    files.upload.mockImplementationOnce(async (file) => {
      await sendCampaignNow('one');
      return pdf(file.fileName);
    });
    const late = { bytes: new Uint8Array(8), fileName: 'late.pdf' };
    await expect(attachCampaignPdf('one', late)).rejects.toThrow(
      "A queued newsletter's PDF can no longer be changed",
    );
    expect(now()).toMatchObject({ status: 'queued', pdf: pdf('first.pdf') });
    expect(files.remove.mock.calls).toEqual([['one/late.pdf']]);
  });

  it('keeps what a colleague changed while its PDF was put on the website', async () => {
    seed('draft');
    files.toWebsite.mockImplementationOnce(async () => {
      await updateCampaign('one', { description: 'With the rates of December.' });
      return { url: 'https://cdn.test/one.pdf', publicPath: 'one.pdf' };
    });
    await publishCampaign('one');
    expect(now()).toMatchObject({
      description: 'With the rates of December.',
      website: { slug: expect.any(String) },
      publishToWebsite: true,
    });
  });
});
