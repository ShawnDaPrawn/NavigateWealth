import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import * as tracking from '../publications-email-engagement-service.ts';
import app from '../publications-notifications-routes.ts';

// Keep the tracking indexes, campaign reads, validators and HTTP handlers real.
// Delivery and the scheduled background worker must never run in these tests.
const io = vi.hoisted(() => ({
  record: vi.fn(),
  process: vi.fn(),
  recovery: vi.fn(),
  blast: vi.fn(),
  resume: vi.fn(),
  finalize: vi.fn(),
  repair: vi.fn(),
  getJob: vi.fn(),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'FORBIDDEN',
  ),
}));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: io.record } }));
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));
vi.mock('../email-service.ts', () => ({ sendEmail: vi.fn() }));
vi.mock('../newsletter-group-service.ts', () => ({
  backfillLegacyNewsletterSubscribersToGroup: vi.fn(),
}));
vi.mock('../publications-notification-service.ts', async (original) => ({
  ...(await original<typeof import('../publications-notification-service.ts')>()),
  processArticleNotificationJobs: io.process,
  recoverInterruptedPublishBlasts: io.recovery,
  sendArticlePublishedNotificationsBlastThenRetryQueue: io.blast,
  resumeArticleNotificationDelivery: io.resume,
  finalizeActiveArticleNotificationJobsForPublish: io.finalize,
  repairPublishNotificationCampaignFromTracking: io.repair,
  getArticleNotificationJob: io.getJob,
}));

const article = {
  id: 'a',
  title: 'Investing',
  slug: 'investing',
  status: 'published',
  published_at: '2026-01-01',
};
const recipient = { email: 'test@example.test', name: '', firstName: '' };
const input = { article, recipient };
const campaign = {
  id: 'c',
  articleId: 'a',
  source: 'publish',
  updatedAt: '2026-02-01',
  status: 'queue_failed',
  intendedRecipientCount: 0,
  sentCount: 0,
  pendingCount: 0,
  sendingCount: 0,
  failedRetryableCount: 0,
  failedTerminalCount: 0,
};
const detail = '/articles/a/email-engagement';
const retry = '/articles/a/retry-undelivered';
const list = '/email-engagement/summary';
const manual = '/notification-jobs/process';
const cron = '/cron/process-notification-jobs';
const queued = { id: 'j', recipientCount: 2, status: 'queued' };
const limits = { maxJobs: 3, maxBatchesPerJob: 2 };
const addCampaign = (over = {}) =>
  kvStore.set('article_notification_campaign:c', { ...campaign, ...over });
async function call(path: string, body?: unknown, status = 200) {
  const res = await request(app, path, body === undefined ? {} : { method: 'POST', body });
  const result = await res.json();
  expect(res.status, JSON.stringify(result)).toBe(status);
  return result;
}
beforeEach(() => {
  kvStore.clear();
  vi.resetAllMocks();
  vi.stubGlobal('Deno', {
    env: { get: (key: string) => (key === 'SUPABASE_SERVICE_ROLE_KEY' ? 't' : undefined) },
  });
  io.record.mockResolvedValue(undefined);
  io.process.mockResolvedValue({ jobs: [], advancedJobs: 1 });
  kvStore.set('article:a', article);
});
afterEach(() => vi.unstubAllGlobals());

it('keeps deleted articles opt-in and selects the latest publish campaign without double counting reshares', async () => {
  kvStore.set('article_deleted:b', { ...article, id: 'b', deleted_at: '2026-02-02' });
  kvStore.set('article_notification_campaign:old', {
    ...campaign,
    id: 'old',
    updatedAt: '2026-01-01',
  });
  addCampaign({
    intendedRecipientCount: 8,
    status: 'running',
    sentCount: 2,
    pendingCount: 3,
    sendingCount: 1,
    failedRetryableCount: 1,
    failedTerminalCount: 1,
    lastActivityAt: '2026-02-01',
  });
  await tracking.createArticleEmailTrackingRecord({ ...input, source: 'reshare' });
  expect((await call(list)).data).toMatchObject([
    {
      campaignId: 'c',
      intendedRecipientCount: 8,
      publishPending: 5,
      resharePending: 1,
      undelivered: 6,
      sent: 2,
      failed: 1,
    },
  ]);
  expect((await call(list + '?include_deleted=true')).data[1]).toMatchObject({
    isDeleted: true,
    deletedAt: '2026-02-02',
    articleId: 'b',
  });
});

it.each([false, true])(
  'trusts sent records over an empty failed campaign even when repair fails (terminal %s)',
  async (terminal) => {
    const { token } = await tracking.createArticleEmailTrackingRecord(input);
    await tracking.markArticleEmailDeliverySent(token);
    addCampaign({ lastError: 'stopped' });
    if (terminal) {
      const extra = await tracking.createArticleEmailTrackingRecord({
        article,
        recipient: { ...recipient, email: 'extra@example.test' },
      });
      await tracking.markArticleEmailDeliveryFailed(extra.token, '', 'failed_terminal');
      io.repair.mockRejectedValueOnce(new Error('offline'));
    }
    const { summary, recipients } = (await call(detail)).data;
    expect(io.repair).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), {
      lastError: 'stopped',
    });
    expect(summary).toMatchObject({
      sent: 1,
      failed: Number(terminal),
      pending: 0,
      campaignStatus: terminal ? 'completed_with_failures' : 'completed',
    });
    expect(recipients).toHaveLength(terminal ? 2 : 1);
  },
);

it('deduplicates publish retries and counts readers once across repeat opens and reads', async () => {
  const { token } = await tracking.createArticleEmailTrackingRecord(input);
  await tracking.markArticleEmailDeliverySent(token, { providerMessageId: 'provider' });
  await tracking.markArticleEmailDeliverySent(token);
  await tracking.markArticleEmailOpened(token);
  await tracking.markArticleEmailOpened(token);
  await tracking.markArticleEmailRead(token);
  const seen = await tracking.markArticleEmailRead(token);
  expect(seen).toMatchObject({ openCount: 2, readCount: 2, providerMessageId: 'provider' });
  expect(await tracking.markArticleEmailDeliveryAttemptStarted(token)).toEqual(seen);
  expect(await tracking.createArticleEmailTrackingRecord(input)).toEqual(seen);
  const { summary } = (await call(detail)).data;
  expect(summary).toMatchObject({
    read: 1,
    opened: 1,
    readRate: 100,
    openRate: 100,
    lastActivityAt: seen?.lastReadAt,
  });
  expect(io.repair).toHaveBeenCalledOnce();
});

it('recovers the article from tracking alone and keeps reshares out of publish retry lists', async () => {
  kvStore.delete('article:a');
  await call(detail, undefined, 404);
  const [a, b] = await tracking.createArticleEmailTrackingRecords([
    input,
    { ...input, source: 'reshare' },
  ]);
  await tracking.markArticleEmailDeliveryFailed(a.token, '');
  await tracking.markArticleEmailDeliverySent(b.token);
  await tracking.markArticleEmailRead(b.token);
  expect(await tracking.listUndeliveredArticleEmailTrackingRecords('a', 'publish')).toMatchObject([
    { token: a.token, deliveryError: 'Delivery failed' },
  ]);
  expect((await call(list)).data).toMatchObject([
    { articleTitle: article.title, publishPending: 1, sent: 1, opened: 1, read: 1 },
  ]);
  expect((await tracking.createArticleEmailTrackingRecords([input]))[0].token).toBe(a.token);
  expect(io.repair).not.toHaveBeenCalled();
});

it('reports on every recipient of every article from one read of the tracking rows', async () => {
  for (let n = 0; n < 500; n++) kvStore.set('article_email_tracking:a:' + n, null);
  for (let n = 0; n < 1200; n++) {
    kvStore.set('article_email_tracking:b:' + n, {
      articleId: 'b',
      articleTitle: 'Second article',
      source: 'publish',
      deliveryStatus: n ? 'sent' : 'failed',
    });
  }
  vi.mocked(kv.listByPrefix).mockClear();
  const { data } = await call(list);
  expect(data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ articleId: 'b', sent: 1199, publishPending: 1 }),
      expect.objectContaining({ articleId: 'a', sent: 0 }),
    ]),
  );
  const reads = vi.mocked(kv.listByPrefix).mock.calls.map(([prefix]) => prefix);
  expect(reads.filter((prefix) => prefix.startsWith('article_email_tracking:'))).toHaveLength(1);
});

it('ignores events for untracked recipients', async () => {
  await tracking.markArticleEmailDeliverySent('missing');
  await tracking.markArticleEmailDeliveryFailed('missing', 'error');
  expect(await tracking.markArticleEmailOpened('')).toBeNull();
  expect(await tracking.markArticleEmailRead('missing')).toBeNull();
  expect(await tracking.markArticleEmailDeliveryAttemptStarted('missing')).toBeNull();
  expect(await tracking.createArticleEmailTrackingRecords([])).toEqual([]);
  expect(kvStore.size).toBe(1);
});

it('validates the audience and publication state before any retry or audit', async () => {
  await call(retry, { source: 'unknown' }, 400);
  for (const update of [{ status: 'draft' }, { published_at: null }]) {
    kvStore.set('article:a', { ...article, ...update });
    await call(retry, { blastAll: true }, 400);
  }
  kvStore.clear();
  await call(retry, {}, 404);
  expect(io.resume).not.toHaveBeenCalled();
  expect(io.blast).not.toHaveBeenCalled();
  expect(io.record).not.toHaveBeenCalled();
});

it.each([0, 2])(
  'limits reshare retries to %i undelivered recipients despite blastAll',
  async (recipientCount) => {
    io.resume.mockResolvedValue({ ...queued, recipientCount });
    const { data, message } = await call(retry, { source: 'reshare', blastAll: true });
    expect(io.resume).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), {
      source: 'reshare',
    });
    expect(io.process).toHaveBeenCalledTimes(recipientCount ? 1 : 0);
    expect(io.blast).not.toHaveBeenCalled();
    expect(data).toMatchObject({ mode: 'resume_undelivered', recipientCount });
    expect(message).toContain(recipientCount ? 'Queued retry' : 'No undelivered');
  },
);

it.each([0, 2])(
  'reports a completed blast to %i readers without a retry queue',
  async (recipientCount) => {
    io.blast.mockResolvedValue({ blast: { recipientCount, sent: recipientCount, failed: 0 } });
    const { data, message } = await call(retry, { blastAll: true });
    expect(io.finalize).toHaveBeenCalledWith('a');
    expect(io.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'article_delivery_blast_all', entityId: 'a' }),
    );
    expect(data).toMatchObject({
      mode: 'blast_all',
      id: 'blast-a',
      processedCount: recipientCount,
      progressPercent: 100,
    });
    expect(message).toContain(recipientCount ? 'Blast sent' : 'Blast complete');
  },
);

it.each([false, true])(
  'reports remaining blast retries when immediate processing fails (%s)',
  async (fails) => {
    io.blast.mockResolvedValue({ blast: { recipientCount: 9 }, retryJob: queued });
    if (fails) io.process.mockRejectedValueOnce(new Error('busy'));
    else io.process.mockResolvedValueOnce({ jobs: [{ ...queued, recipientCount: 1 }] });
    const result = await call(retry, { blastAll: true });
    expect(result.message).toContain((fails ? 2 : 1) + ' queued for retry');
    expect(io.process).toHaveBeenCalledWith({ jobId: 'j', maxJobs: 1, maxBatchesPerJob: 1 });
  },
);

it('keeps processor status distinct from job and campaign lookups', async () => {
  await call('/notification-jobs/processor-status');
  expect(io.getJob).not.toHaveBeenCalled();
  await call('/notification-jobs/j', undefined, 404);
  await call('/notification-campaigns/c', undefined, 404);
  io.getJob.mockResolvedValue(queued);
  addCampaign();
  expect((await call('/notification-jobs/j')).data).toEqual(queued);
  expect((await call('/notification-campaigns/c')).data).toEqual(campaign);
});
it('applies only numeric manual limits, trimming job ids', async () => {
  await call(manual, { ...limits, jobId: ' j ' });
  expect(io.process).toHaveBeenCalledWith({ ...limits, jobId: 'j', mode: 'manual' });
  await request(app, manual, { method: 'POST', raw: '{' });
  expect(io.process).toHaveBeenLastCalledWith({ mode: 'manual' });
  expect(io.recovery).not.toHaveBeenCalled();
});
it('denies unauthorised cron requests and isolates recovery failures from processing', async () => {
  expect((await request(app, cron, { method: 'POST', auth: false })).status).toBe(401);
  expect(io.process).not.toHaveBeenCalled();
  io.recovery
    .mockResolvedValueOnce({ recovered: ['a'], errors: [] })
    .mockResolvedValueOnce({ recovered: [], errors: ['failed'] })
    .mockRejectedValueOnce(new Error('recovery failed'));
  for (const body of [limits, {}, {}]) expect((await call(cron, body)).data.advancedJobs).toBe(1);
  expect(io.process).toHaveBeenCalledWith({ ...limits, mode: 'cron' });
  expect(io.recovery).toHaveBeenCalledTimes(3);
  io.process.mockRejectedValueOnce(new Error('private failure'));
  expect((await call(cron, {}, 500)).error).toBe('Failed to process article notification jobs');
});
