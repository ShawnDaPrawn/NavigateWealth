/**
 * deleteCampaign — a newsletter goes only once its PDFs are gone.
 *
 * It used to remove the campaign first and then its PDFs, only warning when
 * Storage refused, so the PDFs stayed with nothing pointing at them. The
 * campaign is now kept, and the delete can be tried again.
 *
 * Real: the service and the repositories over the in-memory KV. Stubbed: the
 * storage sweep and the modules the service imports for sending.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const sweep = vi.hoisted(() => ({
  removeNewsletterPdfs: vi.fn(async (_campaignId: string) => undefined),
}));

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../communication-repo.ts', () => ({ getGroupById: vi.fn(), getGroups: vi.fn() }));
vi.mock('../communication-messaging.ts', () => ({ getAllClients: vi.fn() }));
vi.mock('../newsletter-service.ts', () => ({ listSubscribers: vi.fn(), getStats: vi.fn() }));
vi.mock('../newsletter-group-service.ts', () => ({ removeNewsletterSubscriber: vi.fn() }));
vi.mock('../email-service.ts', () => ({
  createEmailTemplate: (content: string) => content,
  createPlainTextEmail: (content: string) => content,
  getFooterSettings: async () => ({}),
  sendEmail: vi.fn(),
}));
vi.mock('../newsletter-studio-storage.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../newsletter-studio-storage.ts')>()),
  removeNewsletterPdfs: sweep.removeNewsletterPdfs,
}));

import { kvStore } from './helpers/contract-harness.ts';
import { deleteCampaign } from '../newsletter-studio-service.ts';

const KEY = 'nlstudio:campaign:camp-1';

beforeEach(() => {
  kvStore.clear();
  sweep.removeNewsletterPdfs.mockReset().mockResolvedValue(undefined);
  kvStore.set(KEY, {
    id: 'camp-1',
    title: 'August newsletter',
    status: 'draft',
    listIds: [],
    pdf: { storagePath: 'camp-1/a.pdf', fileName: 'a.pdf', sizeBytes: 10 },
    website: null,
  });
});

describe('deleteCampaign', () => {
  it("removes the campaign's PDFs, then the campaign", async () => {
    await deleteCampaign('camp-1');
    expect(sweep.removeNewsletterPdfs).toHaveBeenCalledWith('camp-1');
    expect(kvStore.has(KEY)).toBe(false);
  });

  it('keeps the campaign when its PDFs cannot be removed, so the delete can be retried', async () => {
    sweep.removeNewsletterPdfs.mockRejectedValueOnce(new Error('Storage refused'));
    await expect(deleteCampaign('camp-1')).rejects.toMatchObject({
      statusCode: 502,
      code: 'NEWSLETTER_PDF_REMOVE_FAILED',
    });
    expect(kvStore.has(KEY)).toBe(true);

    await deleteCampaign('camp-1');
    expect(kvStore.has(KEY)).toBe(false);
  });

  it('sweeps the folder even when no PDF is recorded', async () => {
    kvStore.set(KEY, { ...(kvStore.get(KEY) as object), pdf: null });
    await deleteCampaign('camp-1');
    expect(sweep.removeNewsletterPdfs).toHaveBeenCalledWith('camp-1');
  });
});
