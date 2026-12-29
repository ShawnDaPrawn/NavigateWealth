/**
 * Interrupted publish blast recovery — contract tests (GitHub #476)
 * =================================================================
 *
 * The publish route sends to the whole audience inside the request and only
 * queues a retry job for the leftovers AFTER that returns. When the Edge worker
 * is killed mid-blast (answering 546), recipients stay `pending` with no job
 * and nothing ever sends to them. `recoverInterruptedPublishBlasts` is the
 * cron-side net for that case.
 *
 * Nothing but the clock is mocked. Tracking records, jobs and the retry queue
 * all run for real against the in-memory KV.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../article-link-origin.ts', () => ({
  articleLinkOrigin: vi.fn(async () => 'https://www.navigatewealth.co'),
}));
vi.mock('../newsletter-group-service.ts', () => ({
  backfillLegacyNewsletterSubscribersToGroup: vi.fn(async () => undefined),
}));
vi.mock('../email-service.ts', () => ({
  sendEmail: vi.fn(async () => ({ success: true })),
  getFooterSettings: vi.fn(async () => ({ companyName: 'Navigate Wealth' })),
  createEmailTemplate: (body: string) => body,
}));

import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import {
  INTERRUPTED_BLAST_MAX_AGE_MS,
  INTERRUPTED_BLAST_MIN_AGE_MS,
  processArticleNotificationJobs,
  recoverInterruptedPublishBlasts,
  runArticleNotificationDelivery,
} from '../publications-notification-service.ts';
import { sendEmail } from '../email-service.ts';
import { getActiveArticleNotificationJob } from '../publications-notification-helpers.ts';
import { NEWSLETTER_GROUP_KEY } from '../publications-notification-state.ts';
import {
  createArticleEmailTrackingRecord,
  listUndeliveredArticleEmailTrackingRecords,
  markArticleEmailDeliveryAttemptStarted,
  markArticleEmailDeliverySent,
} from '../publications-email-engagement-service.ts';

const ARTICLE = {
  id: 'art-recover',
  title: 'Two-pot reform explained',
  slug: 'two-pot-reform',
  excerpt: 'What changed.',
};

// A UTC minute that is a multiple of the sweep interval, so the sweep runs.
const T0 = new Date('2026-11-02T23:50:00.000Z');
const minutes = (n: number) => n * 60_000;

const publishArticle = (status = 'published') =>
  kvStore.set(`article:${ARTICLE.id}`, {
    status,
    title: ARTICLE.title,
    slug: ARTICLE.slug,
    excerpt: ARTICLE.excerpt,
  });

const seedPending = async (emails: string[]) => {
  for (const email of emails) {
    await createArticleEmailTrackingRecord({
      article: ARTICLE,
      recipient: { email, firstName: 'Reader', name: 'Reader Person' },
      source: 'publish',
    });
  }
};

const at = (offsetMs: number) => new Date(T0.getTime() + offsetMs);

beforeEach(() => {
  kvStore.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('recoverInterruptedPublishBlasts', () => {
  it('queues stranded pending recipients on the retry processor', async () => {
    publishArticle();
    await seedPending(['a@example.com', 'b@example.com']);

    const now = at(INTERRUPTED_BLAST_MIN_AGE_MS + minutes(10));
    vi.setSystemTime(now);
    const result = await recoverInterruptedPublishBlasts(now);

    expect(result.ran).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.recovered).toHaveLength(1);
    expect(result.recovered[0].articleId).toBe(ARTICLE.id);
    expect(result.recovered[0].recipientCount).toBe(2);

    const job = await getActiveArticleNotificationJob(ARTICLE.id, 'publish', 'retry_undelivered');
    expect(job).not.toBeNull();
  });

  it('leaves nobody out when the worker dies half way through the audience', async () => {
    publishArticle();
    const emails = Array.from({ length: 45 }, (_, i) => `reader${i}@example.com`);
    kvStore.set(NEWSLETTER_GROUP_KEY, { externalContacts: emails.map((email) => ({ email })) });
    // The worker is killed during the second batch of 20: those sends never come back.
    vi.mocked(sendEmail).mockImplementation(async () => {
      const { length } = vi.mocked(sendEmail).mock.calls;
      return length > 20 ? new Promise(() => {}) : { success: true };
    });
    void runArticleNotificationDelivery(ARTICLE);
    await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(40));

    const now = at(INTERRUPTED_BLAST_MIN_AGE_MS + minutes(10));
    vi.setSystemTime(now);
    const { recovered } = await recoverInterruptedPublishBlasts(now);
    expect(recovered).toMatchObject([{ recipientCount: 25 }]);

    // The retry job then reaches all of them, and nobody from the first batch again.
    const reached = vi
      .mocked(sendEmail)
      .mock.calls.slice(0, 20)
      .map(([to]) => to);
    vi.mocked(sendEmail).mockReset();
    for (let run = 0; run < 3; run++) await processArticleNotificationJobs({ mode: 'automated' });
    const finished = vi.mocked(sendEmail).mock.calls.map(([to]) => to);
    expect([...reached, ...finished].sort()).toEqual([...emails].sort());
  });

  it('stays out of the way while somebody is sending the article again', async () => {
    publishArticle();
    await seedPending(['a@example.com', 'b@example.com']);
    vi.setSystemTime(at(minutes(29)));
    const [first] = await listUndeliveredArticleEmailTrackingRecords(ARTICLE.id);
    await markArticleEmailDeliveryAttemptStarted(first.token);

    // The other row is half an hour old and has no job, but it is next in line.
    expect((await recoverInterruptedPublishBlasts(at(minutes(30)))).recovered).toEqual([]);
    // If that run dies too, the sweep takes over ten minutes later.
    expect((await recoverInterruptedPublishBlasts(at(minutes(40)))).recovered).toMatchObject([
      { recipientCount: 2 },
    ]);
  });

  it('does nothing outside its sweep minute', async () => {
    publishArticle();
    await seedPending(['a@example.com']);

    const now = new Date(T0.getTime() + INTERRUPTED_BLAST_MIN_AGE_MS + minutes(11)); // :01
    vi.setSystemTime(now);
    const result = await recoverInterruptedPublishBlasts(now);

    expect(result.ran).toBe(false);
    expect(result.recovered).toEqual([]);
    expect(await getActiveArticleNotificationJob(ARTICLE.id, 'publish', 'retry_undelivered')).toBe(
      null,
    );
  });

  it('leaves records alone while a live blast could still be sending them', async () => {
    publishArticle();
    // Seeded four minutes before the sweep minute (23:50), so only the age
    // guard can be what stops it: the minute itself is a sweep minute.
    vi.setSystemTime(new Date(T0.getTime() - minutes(4)));
    await seedPending(['a@example.com']);

    vi.setSystemTime(T0);
    const result = await recoverInterruptedPublishBlasts(T0);

    expect(result.ran).toBe(true);
    expect(result.recovered).toEqual([]);
    expect(await getActiveArticleNotificationJob(ARTICLE.id, 'publish', 'retry_undelivered')).toBe(
      null,
    );
  });

  it('does not mail out an announcement older than the recovery window', async () => {
    publishArticle();
    await seedPending(['a@example.com']);

    const now = at(INTERRUPTED_BLAST_MAX_AGE_MS + minutes(10));
    vi.setSystemTime(now);
    const result = await recoverInterruptedPublishBlasts(now);

    expect(result.ran).toBe(true);
    expect(result.recovered).toEqual([]);
    expect(await getActiveArticleNotificationJob(ARTICLE.id, 'publish', 'retry_undelivered')).toBe(
      null,
    );
  });

  it('queues only the recipients inside the window when an article has mixed ages', async () => {
    publishArticle();
    // Seeded relative to the sweep minute (T0): far too old, in the window,
    // and still young enough to be a live blast.
    vi.setSystemTime(new Date(T0.getTime() - INTERRUPTED_BLAST_MAX_AGE_MS - minutes(60)));
    await seedPending(['too-old@example.com']);
    vi.setSystemTime(new Date(T0.getTime() - minutes(20)));
    await seedPending(['stranded@example.com']);
    vi.setSystemTime(new Date(T0.getTime() - minutes(2)));
    await seedPending(['in-flight@example.com']);

    vi.setSystemTime(T0);
    const result = await recoverInterruptedPublishBlasts(T0);

    expect(result.errors).toEqual([]);
    expect(result.recovered).toHaveLength(1);
    expect(result.recovered[0].recipientCount).toBe(1);

    const job = await getActiveArticleNotificationJob(ARTICLE.id, 'publish', 'retry_undelivered');
    expect(job?.items.map((item) => item.email)).toEqual(['stranded@example.com']);
  });

  it('ignores recipients that were already delivered', async () => {
    publishArticle();
    await seedPending(['a@example.com']);
    const [record] = await listUndeliveredArticleEmailTrackingRecords(ARTICLE.id, 'publish');
    await markArticleEmailDeliverySent(record.token, { providerMessageId: 'provider-1' });

    const now = at(INTERRUPTED_BLAST_MIN_AGE_MS + minutes(10));
    vi.setSystemTime(now);
    const result = await recoverInterruptedPublishBlasts(now);

    expect(result.recovered).toEqual([]);
  });

  it('asks the database for the undelivered rows and never reads the delivered ones', async () => {
    publishArticle();
    await seedPending(['stranded@example.com']);
    for (let n = 0; n < 50; n++) {
      kvStore.set(`article_email_tracking:old-${n}:t`, {
        articleId: `old-${n}`,
        source: 'publish',
        deliveryStatus: 'sent',
      });
    }

    const now = at(INTERRUPTED_BLAST_MIN_AGE_MS + minutes(10));
    vi.setSystemTime(now);
    vi.mocked(kv.listByPrefix).mockClear();
    const result = await recoverInterruptedPublishBlasts(now);

    expect(result.recovered).toHaveLength(1);
    expect(result.articlesChecked).toBe(1);
    // Reading the rest came to a third of all database requests in December 2026.
    expect(kv.listByPrefix).not.toHaveBeenCalledWith('article_email_tracking:', expect.anything());
  });

  it('leaves an interrupted reshare to the person who sent it', async () => {
    publishArticle();
    await createArticleEmailTrackingRecord({
      article: ARTICLE,
      recipient: { email: 'a@example.com', firstName: 'Reader', name: 'Reader Person' },
      source: 'reshare',
    });

    const now = at(INTERRUPTED_BLAST_MIN_AGE_MS + minutes(10));
    vi.setSystemTime(now);
    const result = await recoverInterruptedPublishBlasts(now);

    expect(result.recovered).toEqual([]);
  });

  it('does not queue a second job when one is already active', async () => {
    publishArticle();
    await seedPending(['a@example.com']);

    const first = at(INTERRUPTED_BLAST_MIN_AGE_MS + minutes(10));
    vi.setSystemTime(first);
    const one = await recoverInterruptedPublishBlasts(first);
    expect(one.recovered).toHaveLength(1);

    const second = new Date(first.getTime() + minutes(10));
    vi.setSystemTime(second);
    const two = await recoverInterruptedPublishBlasts(second);
    expect(two.recovered).toEqual([]);
  });

  it('sends nothing for an article that is no longer published', async () => {
    publishArticle('draft');
    await seedPending(['a@example.com']);

    const now = at(INTERRUPTED_BLAST_MIN_AGE_MS + minutes(10));
    vi.setSystemTime(now);
    const result = await recoverInterruptedPublishBlasts(now);

    expect(result.recovered).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/not published/);
    expect(await getActiveArticleNotificationJob(ARTICLE.id, 'publish', 'retry_undelivered')).toBe(
      null,
    );
  });
});
