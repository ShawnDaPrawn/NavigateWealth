/**
 * How many read a newsletter, as the list and the dashboard say it.
 *
 * Readers come in for days after a newsletter was sent. The figure was counted only when
 * somebody opened the newsletter's own page, so the list said "0% read" until then.
 *
 * Real: the service, the engagement module and the repositories over the in-memory KV.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../communication-repo.ts', () => ({ getGroupById: vi.fn(), getGroups: async () => [] }));
vi.mock('../communication-messaging.ts', () => ({ getAllClients: vi.fn() }));
vi.mock('../newsletter-service.ts', () => ({
  listSubscribers: async () => [],
  getStats: async () => null,
}));
vi.mock('../newsletter-group-service.ts', () => ({ removeNewsletterSubscriber: vi.fn() }));
vi.mock('../email-service.ts', () => ({ sendEmail: vi.fn() }));
vi.mock('../newsletter-studio-storage.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../newsletter-studio-storage.ts')>()),
  signedNewsletterPdfUrl: async () => 'https://signed.test/issue.pdf',
}));

import * as kv from '../kv_store.tsx';
import { kvStore } from './helpers/contract-harness.ts';
import {
  getCampaignStats,
  getDashboardSummary,
  listCampaigns,
  recordCampaignClick,
} from '../newsletter-studio-service.ts';
import { PDF_LINK_ID } from '../newsletter-studio-types.ts';

const CAMPAIGN = 'nlstudio:campaign:august';
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function sent(fields: Record<string, unknown> = {}) {
  kvStore.set(CAMPAIGN, {
    id: 'august',
    title: 'August newsletter',
    status: 'finished',
    pdf: { storagePath: 'august/a.pdf', fileName: 'a.pdf', sizeBytes: 10 },
    recipientCount: 2,
    sentCount: 2,
    failedCount: 0,
    readCount: 0,
    statsRefreshedAt: null,
    createdAt: ago(2 * DAY),
    updatedAt: ago(2 * DAY),
    completedAt: ago(2 * DAY),
    website: null,
    ...fields,
  });
  kvStore.set('nlstudio:audience:august', {
    campaignId: 'august',
    items: ['one', 'two'].map((token) => ({ email: `${token}@example.com`, token })),
  });
  for (const token of ['one', 'two']) {
    kvStore.set(`nlstudio:recipient:august:${token}`, {
      campaignId: 'august',
      token,
      email: `${token}@example.com`,
      deliveryStatus: 'sent',
      openedAt: null,
      clicks: [],
    });
  }
}

const listed = async () => (await listCampaigns()).campaigns[0]!.readCount;
const total = async () => (await getDashboardSummary()).delivery.totalRead;

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
});

describe('the read figure of a sent newsletter', () => {
  it('is in the list and on the dashboard without its own page having been opened', async () => {
    sent();
    await recordCampaignClick('august', 'one', PDF_LINK_ID);
    expect(await listed()).toBe(1);
    expect(await total()).toBe(1);
  });

  it('is counted again for readers who come later, but not at every look', async () => {
    sent();
    expect(await listed()).toBe(0);
    await recordCampaignClick('august', 'one', PDF_LINK_ID);

    vi.mocked(kv.mget).mockClear();
    expect(await listed()).toBe(0);
    expect(kv.mget).not.toHaveBeenCalled();

    sent({ ...(kvStore.get(CAMPAIGN) as object), statsRefreshedAt: ago(6 * 60_000) });
    await recordCampaignClick('august', 'one', PDF_LINK_ID);
    expect(await listed()).toBe(1);
  });

  it('is left as it was counted last once a newsletter is months old', async () => {
    sent({ completedAt: ago(200 * DAY), statsRefreshedAt: ago(100 * DAY), readCount: 2 });
    expect(await listed()).toBe(2);
    expect(kv.mget).not.toHaveBeenCalled();
  });

  it('stays as it was counted last when it cannot be counted now', async () => {
    sent({ readCount: 1 });
    vi.mocked(kv.mget).mockRejectedValueOnce(new Error('timeout'));
    expect(await listed()).toBe(1);
  });

  it.each([
    ['published', { website: { slug: 'august' } }],
    ['deleted', null],
  ])('does not undo that the newsletter was %s while it was counted', async (_what, change) => {
    sent();
    const read = vi.mocked(kv.mget).getMockImplementation()!;
    vi.mocked(kv.mget).mockImplementationOnce(async (keys: string[]) => {
      if (change) kvStore.set(CAMPAIGN, { ...(kvStore.get(CAMPAIGN) as object), ...change });
      else kvStore.delete(CAMPAIGN);
      return read(keys);
    });

    await getCampaignStats('august');

    const after = kvStore.get(CAMPAIGN) as { website?: unknown } | undefined;
    expect(after?.website).toEqual(change?.website);
  });
});
