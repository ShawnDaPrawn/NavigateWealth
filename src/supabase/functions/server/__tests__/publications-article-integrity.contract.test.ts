/**
 * One article row, several writers: the scheduler, an editor, a colleague, a reader's
 * page view and a restore. Each must act on the article as it is now, and never put back
 * an older copy. The routes and version store are real; email, search and site rebuild
 * are captured.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { afterReading, kvStore } from './helpers/contract-harness.ts';

const { notifications, effects, may } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return {
    notifications: {
      sendArticlePublishedNotificationsBlastThenRetryQueue: vi.fn(),
      getArticleNotificationCampaign: vi.fn(),
      createArticleNotificationQueueFailedCampaign: vi.fn(),
      processArticleNotificationJobs: vi.fn(),
    },
    effects: { rebuild: vi.fn(), sync: vi.fn(), remove: vi.fn() },
    may: { publish: true },
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    callerMay: (_c: unknown, action: 'publish') => may[action],
    NOT_GIVEN: { error: 'Not given', code: 'FORBIDDEN_ACTION' },
    requireAdmin: makeRoleGate(['admin'], 'FORBIDDEN'),
    requireAuth: makeRoleGate([], ''),
  };
});
vi.mock('../error.middleware.ts', () => ({ asyncHandler: (fn: unknown) => fn }));
vi.mock('../publications-notification-service.ts', () => notifications);
vi.mock('../publications-email-engagement-service.ts', () => ({}));
vi.mock('../site-rebuild-trigger.ts', () => ({ triggerSiteRebuild: effects.rebuild }));
vi.mock('../vasco-index-sync.ts', () => ({
  syncArticleIndexInBackground: effects.sync,
  removeArticleFromIndexInBackground: effects.remove,
  removeArticlesFromIndexInBackground: vi.fn(),
}));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: async () => {} } }));

import articles from '../publications-articles-routes.ts';
import lifecycle from '../publications-lifecycle-routes.ts';
import scheduling from '../publications-tags-scheduling-routes.ts';
import site from '../publications-site-routes.ts';

const app = { articles, lifecycle, scheduling, site };
const notify = notifications.sendArticlePublishedNotificationsBlastThenRetryQueue;

function seed(id: string, extra: Record<string, unknown> = {}) {
  const row = {
    id,
    title: 'Two-pot withdrawals',
    slug: id,
    excerpt: 'What changes',
    body: '<p>First text</p>',
    status: 'published',
    updated_at: '2026-01-01T08:00:00.000Z',
    ...extra,
  };
  kvStore.set(`article:${id}`, row);
  return row;
}
const stored = (id: string) => kvStore.get(`article:${id}`) as Record<string, unknown> | undefined;

async function call(group: keyof typeof app, method: string, path: string, body?: unknown) {
  const res = await app[group].request(path, {
    method,
    headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, ...(await res.json()) };
}

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  may.publish = true;
  notify.mockResolvedValue({ blast: { recipientCount: 1 }, retryJob: null });
  notifications.processArticleNotificationJobs.mockResolvedValue({ jobs: [] });
});

describe.each(['/cron/process-scheduled', '/process-scheduled'])(
  'scheduled publishing, %s',
  (url) => {
    const due = { status: 'scheduled', scheduled_for: '2026-01-02T06:00:00.000Z' };

    it('leaves alone what changed while an earlier article was being emailed', async () => {
      seed('a1', due);
      seed('a2', due);
      seed('a3', due);
      const corrected = seed('a4', due);
      notify.mockImplementationOnce(async () => {
        seed('a2', { status: 'draft', updated_at: '2026-01-02T06:00:01.000Z' });
        kvStore.delete('article:a3');
        const updated_at = '2026-01-02T06:00:02.000Z';
        kvStore.set('article:a4', { ...corrected, title: 'Corrected title', updated_at });
        return { blast: { recipientCount: 1 }, retryJob: null };
      });

      expect((await call('scheduling', 'POST', url)).data.processed).toBe(1);
      expect(stored('a2')).toMatchObject({ status: 'draft' });
      expect(stored('a3')).toBeUndefined();
      expect(stored('a4')).toMatchObject({ status: 'scheduled', title: 'Corrected title' });
      expect(notify).toHaveBeenCalledTimes(1);

      // The corrected one is still due, so the next run publishes and emails what it says now.
      expect((await call('scheduling', 'POST', url)).data.processed).toBe(1);
      expect(stored('a4')).toMatchObject({ status: 'published', title: 'Corrected title' });
      expect(notify).toHaveBeenLastCalledWith(
        expect.objectContaining({ title: 'Corrected title' }),
      );
    });

    it('publishes and emails once when two runs overlap', async () => {
      seed('a1', due);
      await Promise.all([call('scheduling', 'POST', url), call('scheduling', 'POST', url)]);
      expect(stored('a1')).toMatchObject({ status: 'published', published_at: due.scheduled_for });
      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('asks for the site rebuild before the emails, which can outlive the worker', async () => {
      seed('a1', due);
      await call('scheduling', 'POST', url);
      expect(effects.rebuild).toHaveBeenCalledBefore(notify);
    });
  },
);

describe('a reader opening an article', () => {
  /** Runs `during` between the page view reading the article and writing it back. */
  async function viewWhile(during: () => void) {
    const kv = await import('../kv_store.tsx');
    vi.mocked(kv.get).mockImplementationOnce(async (key: string) => {
      const read = structuredClone(kvStore.get(key));
      during();
      return read;
    });
    return call('lifecycle', 'POST', '/articles/a1/increment-views');
  }

  it('is counted', async () => {
    seed('a1', { view_count: 4 });
    expect((await call('lifecycle', 'POST', '/articles/a1/increment-views')).data).toEqual({
      view_count: 5,
    });
    expect(stored('a1')).toMatchObject({ view_count: 5, body: '<p>First text</p>' });
  });

  it('cannot put back the text an editor has just corrected', async () => {
    seed('a1', { view_count: 4 });
    const corrected = { body: '<p>Corrected</p>', updated_at: '2026-01-01T09:00:00.000Z' };
    const res = await viewWhile(() => seed('a1', { view_count: 4, ...corrected }));
    expect(res.status).toBe(200);
    expect(stored('a1')).toMatchObject(corrected);
  });

  it('cannot bring back an article that was taken down', async () => {
    seed('a1');
    await viewWhile(() => kvStore.delete('article:a1'));
    expect(stored('a1')).toBeUndefined();
  });
});

describe('two people editing one article', () => {
  it('refuses a save made from an older copy, and keeps the newer text', async () => {
    const opened = seed('a1').updated_at;
    const first = await call('articles', 'PUT', '/articles/a1', {
      body: '<p>Thandi was here</p>',
      expected_updated_at: opened,
    });
    expect(first.status).toBe(200);
    expect(stored('a1')).not.toHaveProperty('expected_updated_at');

    const second = await call('articles', 'PUT', '/articles/a1', {
      body: '<p>First text, one comma more</p>',
      expected_updated_at: opened,
    });
    expect(second.status).toBe(409);
    expect(second.error).toContain('changed while you had it open');
    expect(stored('a1')).toMatchObject({ body: '<p>Thandi was here</p>' });

    // The first editor carries on from what the server gave back.
    const next = await call('articles', 'PUT', '/articles/a1', {
      title: 'Two-pot withdrawals explained',
      slug: 'a1',
      expected_updated_at: first.data.updated_at,
    });
    expect(next.status).toBe(200);
  });

  it('lets only one of two saves through at the same moment', async () => {
    seed('a1');
    const saves = await Promise.all([
      call('articles', 'PUT', '/articles/a1', { excerpt: 'One' }),
      call('articles', 'PUT', '/articles/a1', { excerpt: 'Two' }),
    ]);
    expect(saves.map((save) => save.status).sort()).toEqual([200, 409]);
  });

  it.each([
    ['archive', 'archived'],
    ['unarchive', 'draft'],
    ['unpublish', 'draft'],
    ['schedule', 'scheduled'],
  ])('keeps what a colleague saves at the moment of an %s', async (step, status) => {
    const row = seed('a1');
    const saved = { ...row, body: '<p>Corrected</p>', updated_at: '2026-01-01T08:00:01.000Z' };
    await afterReading('article:a1', () => kvStore.set('article:a1', saved));
    const when = { scheduled_publish_at: '2030-01-01T08:00:00.000Z' };
    expect(await call('lifecycle', 'POST', `/articles/a1/${step}`, when)).toMatchObject({
      status: 200,
    });
    expect(stored('a1')).toMatchObject({ body: '<p>Corrected</p>', status });
  });

  it('emails the subscribers once when both press Publish', async () => {
    seed('a1', { status: 'draft' });
    const publish = () => call('articles', 'POST', '/articles/a1/publish', {});
    const presses = await Promise.all([publish(), publish()]);
    expect(presses.map((press) => press.status).sort()).toEqual([200, 409]);
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

describe('restoring an earlier version', () => {
  async function restoreFirstDraft(extra: Record<string, unknown>) {
    seed('a1', { status: 'draft', slug: 'working-title', title: 'Working title' });
    const { data: version } = await call('site', 'POST', '/versions/a1', {});
    seed('a1', { title: 'Now', updated_at: '2026-01-03T08:00:00.000Z', ...extra });
    return call('site', 'POST', `/versions/a1/${version.id}/restore`);
  }

  it('brings back the text of a live article without taking it offline', async () => {
    const live = { status: 'published', published_at: '2026-01-02T06:00:00.000Z' };
    const { data } = await restoreFirstDraft({ ...live, is_featured: true });
    expect(data).toMatchObject({ ...live, title: 'Working title', slug: 'a1', is_featured: true });
    expect(stored('a1')).toEqual(data);
    // Search and the sitemap have to follow the text that is now live.
    expect(effects.rebuild).toHaveBeenCalledWith('article_restored:a1');
    expect(effects.sync).toHaveBeenCalledWith(data, 'article_restored');
  });

  it('does not publish an article that has been taken offline', async () => {
    seed('a1', { status: 'published' });
    const { data: version } = await call('site', 'POST', '/versions/a1', {});
    seed('a1', { status: 'draft', title: 'Now', updated_at: '2026-01-03T08:00:00.000Z' });
    await call('site', 'POST', `/versions/a1/${version.id}/restore`);
    expect(stored('a1')).toMatchObject({ status: 'draft', title: 'Two-pot withdrawals' });
    expect(effects.rebuild).not.toHaveBeenCalled();
  });
});

describe('somebody who may edit articles, but not publish them', () => {
  const article = { title: 'New', excerpt: 'e', body: 'b', category_id: 'c', type_id: 't' };
  beforeEach(() => {
    may.publish = false;
  });

  it.each([
    ['draft', 'published'],
    ['draft', 'scheduled'],
    ['published', 'draft'],
    ['scheduled', 'archived'],
  ])('does not take one from %s to %s by saving it', async (before, after) => {
    const row = seed('a', { status: before });
    const change = { status: after, scheduled_for: '2030-01-01T08:00:00.000Z' };
    const refused = await call('articles', 'PUT', '/articles/a', change);
    expect(refused).toMatchObject({ status: 403, code: 'FORBIDDEN_ACTION' });
    expect(stored('a')).toEqual(row);
    expect(notify).not.toHaveBeenCalled();
  });

  it('archives a draft, but not what is on the website', async () => {
    seed('a', { status: 'scheduled' });
    seed('b', { status: 'draft' });
    const archive = (id: string) => call('lifecycle', 'POST', `/articles/${id}/archive`, {});
    expect(await archive('a')).toMatchObject({ status: 403, code: 'FORBIDDEN_ACTION' });
    expect(stored('a')).toMatchObject({ status: 'scheduled' });
    expect(await archive('b')).toMatchObject({ status: 200 });
    expect(stored('b')).toMatchObject({ status: 'archived' });
  });

  it('does not write a new one straight onto the website', async () => {
    const live = { ...article, status: 'published' };
    expect(await call('articles', 'POST', '/articles', live)).toMatchObject({ status: 403 });
    expect(kvStore.size).toBe(0);
  });

  it('writes drafts and corrects what is on the website', async () => {
    seed('a');
    const correction = { title: 'Corrected', status: 'published' };
    expect(await call('articles', 'PUT', '/articles/a', correction)).toMatchObject({ status: 200 });
    expect(stored('a')).toMatchObject({ title: 'Corrected', status: 'published' });
    expect(await call('articles', 'POST', '/articles', article)).toMatchObject({ status: 201 });
  });
});
