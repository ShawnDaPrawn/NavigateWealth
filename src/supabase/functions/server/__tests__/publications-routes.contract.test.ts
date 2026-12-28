/**
 * Exercise the mounted publications routes against an in-memory store. Keep scheduling,
 * article mutations and public visibility decisions real, and capture calls to email,
 * search, site rebuild, audit and storage services without contacting live systems.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { kvStore, multipart, request } from './helpers/contract-harness.ts';

// Stub the Deno global + module stubs BEFORE imports evaluate. vi.hoisted runs
// above all imports.
const { notificationService, effects } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  const effects = {
    audit: vi.fn(async () => {}),
    version: vi.fn(),
    rebuild: vi.fn(),
    sync: vi.fn(),
    remove: vi.fn(),
    send: vi.fn(),
    message: vi.fn(() => ({ html: '', text: '' })),
    listUsers: vi.fn(),
    open: vi.fn(),
    read: vi.fn(),
    upload: vi.fn(),
    createBucket: vi.fn(),
    listBuckets: vi.fn(),
  };
  const notificationService = {
    sendArticlePublishedNotificationsBlastThenRetryQueue: vi.fn(),
    getArticleNotificationCampaign: vi.fn(),
    createArticleNotificationQueueFailedCampaign: vi.fn(),
    processArticleNotificationJobs: vi.fn(),
    runArticleNotificationDelivery: vi.fn(),
    getArticleNotificationJob: vi.fn(async () => null),
    getArticleNotificationProcessorState: vi.fn(async () => ({ lastRunAt: null })),
  };
  return { notificationService, effects };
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
    requireAdmin: makeRoleGate(['admin'], 'FORBIDDEN'),
    requireAuth: makeRoleGate(['admin', 'client'], 'FORBIDDEN'),
  };
});
// asyncHandler wraps a handler in try/catch; pass-through is faithful enough
// for the routing/auth contracts under test.
vi.mock('../error.middleware.ts', () => ({ asyncHandler: (fn: any) => fn }));

vi.mock('../email-service.ts', () => ({ sendEmail: effects.send }));
vi.mock('../article-notification-template.ts', () => ({
  createArticleNotificationEmail: effects.message,
}));
vi.mock('../publications-notification-service.ts', () => notificationService);
vi.mock('../publications-email-engagement-service.ts', () => ({
  markArticleEmailOpened: effects.open,
  markArticleEmailRead: effects.read,
}));
vi.mock('../site-rebuild-trigger.ts', () => ({ triggerSiteRebuild: effects.rebuild }));
// Vasco's knowledge index follows article publication state via fire-and-forget
// hooks; embedding is not this suite's concern and must not reach the network.
vi.mock('../vasco-index-sync.ts', () => ({
  syncArticleIndexInBackground: effects.sync,
  removeArticleFromIndexInBackground: effects.remove,
  removeArticlesFromIndexInBackground: vi.fn(),
}));
vi.mock('../publications-phase4-service.ts', () => ({
  TemplateService: { list: vi.fn(async () => []) },
  VersionService: { createVersion: effects.version },
}));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: effects.audit } }));

vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    from: () => ({ select: () => ({ data: [], error: null }) }),
    storage: {
      listBuckets: effects.listBuckets,
      createBucket: effects.createBucket,
      from: () => ({
        upload: effects.upload,
        getPublicUrl: (path: string) => ({ data: { publicUrl: 'https://cdn.test/' + path } }),
      }),
    },
    auth: {
      admin: { listUsers: effects.listUsers },
      getUser: async () => ({ data: { user: null }, error: null }),
    },
  }),
}));

import publications from '../publications-routes.ts';

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  notificationService.processArticleNotificationJobs.mockResolvedValue({ jobs: [] });
});

describe('publications-routes.ts route contracts', () => {
  it('GET / returns the publications service status envelope', async () => {
    const res = await publications.request('/');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ service: 'publications', status: 'active' });
  });

  it('GET /unknown-path returns 404', async () => {
    const res = await publications.request('/this-route-does-not-exist');
    expect(res.status).toBe(404);
  });

  // ---- Auth-guarded routes: 401 without an Authorization header. Locks the
  //      invariant that each group is reachable AND guarded, so the Phase 5c
  //      extraction can't silently drop a mount or its requireAuth guard. ----
  const AUTH_GUARDED: ReadonlyArray<readonly [string, string, RequestInit?]> = [
    ['POST', '/articles/a1/reshare', { method: 'POST', body: '{}' }],
    ['GET', '/email-engagement/summary'],
    ['GET', '/articles/a1/email-engagement'],
    ['POST', '/articles/a1/retry-undelivered', { method: 'POST', body: '{}' }],
    ['GET', '/notification-jobs/j1'],
    ['GET', '/notification-campaigns/c1'],
    ['POST', '/notification-jobs/process', { method: 'POST', body: '{}' }],
    ['GET', '/notification-jobs/processor-status'],
    ['GET', '/press/config'],
    ['PUT', '/press/config', { method: 'PUT', body: '{}' }],
    ['GET', '/team/admin'],
    ['POST', '/team/admin', { method: 'POST', body: '{}' }],
    ['PUT', '/team/admin/t1', { method: 'PUT', body: '{}' }],
  ];
  for (const [label, path, init] of AUTH_GUARDED) {
    it(`${label} ${path} returns 401 without an Authorization header`, async () => {
      const res = await publications.request(path, init as RequestInit);
      expect(res.status).toBe(401);
    });
  }

  // ---- Every route group stays MOUNTED. A representative path per group must
  //      not 404 (it may 200/400/500 depending on shallow mocks — the point is
  //      the route is registered, i.e. its sub-app mount survived). ----
  const MOUNTED: ReadonlyArray<readonly [string, string]> = [
    ['GET', '/categories'],
    ['GET', '/types'],
    ['GET', '/articles'],
    ['GET', '/tags'],
    ['GET', '/stats'],
    ['GET', '/templates'],
    ['GET', '/press/stats'],
    ['GET', '/team'],
  ];
  for (const [label, path] of MOUNTED) {
    it(`${label} ${path} is mounted (not 404)`, async () => {
      const res = await publications.request(path);
      expect(res.status).not.toBe(404);
    });
  }

  // ---- A literal path must not be swallowed by a sibling `:param` route that
  //      was registered first. `/notification-jobs/:jobId` did exactly that to
  //      processor-status, which then answered 404 "Notification job not
  //      found" in production (GitHub #384). ----
  it('GET /notification-jobs/processor-status reaches its own handler, not /:jobId', async () => {
    const res = await publications.request('/notification-jobs/processor-status', {
      headers: { Authorization: 'Bearer test' },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, data: { lastRunAt: null } });
    expect(notificationService.getArticleNotificationProcessorState).toHaveBeenCalledTimes(1);
    expect(notificationService.getArticleNotificationJob).not.toHaveBeenCalled();
  });
});

const draft = {
  title: 'Market News',
  body: 'New rates',
  excerpt: 'Summary',
  category_id: 'market',
  type_id: 'news',
};
const path = '/articles/a';
const due = '2001-02-01T10:00:00.000Z';
const notify = notificationService.sendArticlePublishedNotificationsBlastThenRetryQueue;
const retryJob = { id: 'queue', status: 'queued', recipientCount: 2 };
const blast = { recipientCount: 10 };

function seed(id = 'a', status = 'draft', extra: Record<string, unknown> = {}) {
  const updated_at = '2026-01-01T00:00:00.000Z';
  kvStore.set('article:' + id, { ...draft, id, slug: 'market-news', status, updated_at, ...extra });
}
async function call(method: string, url: string, body?: unknown, status = 200) {
  const res = await publications.request(url, {
    method,
    headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  expect(res.status, JSON.stringify(data)).toBe(status);
  expect(data.success).toBe(status < 400);
  return data;
}

describe('editorial changes', () => {
  it('requires the five core fields and keeps the slug unique', async () => {
    for (const key of Object.keys(draft))
      await call('POST', '/articles', { ...draft, [key]: '' }, 400);
    expect(kvStore.size).toBe(0);
    effects.version.mockRejectedValueOnce(new Error('offline'));
    const { data } = await call('POST', '/articles', draft, 201);
    expect(data).toMatchObject({
      slug: 'market-news',
      author_name: 'Navigate Wealth',
      seo_title: draft.title,
      seo_description: draft.excerpt,
      status: 'draft',
      reading_time_minutes: 1,
    });
    expect(kvStore.get('article:' + data.id)).toEqual(data);
    await call('POST', '/articles', draft, 400);
    expect(kvStore.size).toBe(1);
    expect(effects.rebuild).not.toHaveBeenCalled();
    const live = {
      ...draft,
      slug: 'other',
      author_name: 'Ada',
      seo_title: 'T',
      seo_description: 'D',
      press_category: 'markets',
      last_edited_by: 'editor',
      status: 'published',
    };
    const { data: article } = await call('POST', '/articles', live, 201);
    expect(article).toMatchObject({ ...live, published_at: article.created_at });
    expect(effects.version).toHaveBeenCalledWith(article.id, article, 'editor');
    expect(effects.sync).toHaveBeenCalledWith(article, 'article_created_published');
  });

  it('preserves the route ID and manual reading-time override, recalculates on body changes and avoids slug collisions', async () => {
    seed('b');
    seed('a', 'draft', { slug: 'existing' });
    await call('PUT', path, { status: 'scheduled' }, 400);
    effects.version.mockRejectedValueOnce(new Error('version store offline'));
    const { data } = await call('PUT', path, {
      id: 'b',
      title: 'Market News!',
      reading_time_minutes: 7,
      last_edited_by: 'writer',
    });
    expect(data).toMatchObject({ id: 'a', slug: 'existing', reading_time_minutes: 7 });
    const next = await call('PUT', path, { title: 'Fresh advice', body: 'word '.repeat(201) });
    expect(next.data).toMatchObject({ slug: 'fresh-advice', reading_time_minutes: 2 });
    expect(effects.rebuild).not.toHaveBeenCalled();
    expect(kvStore.get('article:a')).toEqual(next.data);
  });

  it('refuses a slug another article has, and lets an article keep its own', async () => {
    seed('live', 'published');
    seed('a', 'draft', { slug: 'mine' });

    const refused = await call('PUT', path, { title: 'Edited', slug: 'market-news' }, 409);

    expect(refused.error).toBe('An article with this slug already exists');
    expect(kvStore.get('article:a')).toMatchObject({ title: draft.title, slug: 'mine' });
    await call('PUT', path, { title: 'Edited', slug: 'mine' });
    await call('PUT', path, { slug: 'fresh' });
    expect(kvStore.get('article:a')).toMatchObject({ title: 'Edited', slug: 'fresh' });
  });

  it('gives a second copy of an article a slug of its own', async () => {
    seed();

    const slugs = [];
    for (let n = 0; n < 3; n++)
      slugs.push((await call('POST', path + '/duplicate', {}, 201)).data.slug);

    expect(slugs).toEqual(['market-news-copy', 'market-news-copy-2', 'market-news-copy-3']);
  });

  it.each(['PUT', 'POST'])(
    'reports retry progress once and avoids duplicate notifications on live edits (%s)',
    async (method) => {
      seed('a', 'scheduled', { scheduled_for: due });
      notify.mockResolvedValueOnce({ blast, retryJob });
      notificationService.processArticleNotificationJobs.mockResolvedValueOnce({
        jobs: [{ ...retryJob, status: 'running' }],
      });
      notificationService.getArticleNotificationCampaign.mockResolvedValueOnce({
        id: 'camp',
        status: 'processing',
      });
      const response = await call(method, method === 'PUT' ? path : path + '/publish', {
        status: 'published',
      });
      expect(response.notification).toEqual({
        jobId: 'queue',
        campaignId: 'camp',
        recipientCount: 10,
        status: 'running',
      });
      expect(kvStore.get('article:a')).not.toHaveProperty('scheduled_for');
      expect(effects.audit).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ notificationJobId: 'queue' }),
        }),
      );
      await call('PUT', path, { status: 'published', title: 'Live', slug: 'custom' });
      expect(notify).toHaveBeenCalledTimes(1);
      expect(effects.sync).toHaveBeenCalledTimes(2);
    },
  );

  it.each(['PUT', 'POST'])(
    'keeps a publication live on campaign failure and records the cause (%s)',
    async (method) => {
      const url = method === 'PUT' ? path : path + '/publish';
      const fallback = notificationService.createArticleNotificationQueueFailedCampaign;
      for (const failure of [new Error('queue unavailable'), 'failed']) {
        seed();
        const message = failure instanceof Error ? failure.message : 'Notification delivery failed';
        notify.mockRejectedValueOnce(failure);
        fallback.mockResolvedValueOnce(
          failure instanceof Error
            ? { id: 'bad', status: 'failed', intendedRecipientCount: 8 }
            : null,
        );
        const res = await call(method, url, { status: 'published' });
        expect(res.notification.error).toBe(message);
        expect(fallback).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a' }), {
          lastError: message,
        });
        expect(kvStore.get('article:a')).toMatchObject({ status: 'published' });
      }
    },
  );

  it('previews all subscribers, limits a selected reshare and declines invalid requests', async () => {
    const url = path + '/reshare';
    const selected = {
      targetMode: 'selected',
      recipientEmails: ['Reader@Example.org'],
      dryRun: false,
    };
    await call('POST', url, { targetMode: 'other' }, 400);
    await call('POST', url, {}, 404);
    seed();
    await call('POST', url, {}, 400);
    seed('a', 'published', { published_at: due });
    await call('POST', url, { targetMode: 'selected' }, 400);
    const delivery = notificationService.runArticleNotificationDelivery;
    expect(delivery).not.toHaveBeenCalled();
    delivery
      .mockResolvedValueOnce({ dryRun: true, recipientCount: 4 })
      .mockResolvedValueOnce({ dryRun: false, sent: 1 });
    expect((await call('POST', url, {})).message).toContain('Preview ready - 4');
    expect((await call('POST', url, selected)).sent).toBe(1);
    expect(delivery).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a' }), {
      source: 'reshare',
      dryRun: false,
      recipientEmails: ['reader@example.org'],
    });
  });

  it('applies the same visibility transitions to the public site and search index', async () => {
    seed();
    await call('POST', path + '/schedule', {}, 400);
    await call('POST', path + '/schedule', { scheduled_publish_at: due });
    expect(kvStore.get('article:a')).toMatchObject({ scheduled_for: due, status: 'scheduled' });
    const { data } = await call('POST', path + '/publish', { notify_subscribers: false });
    expect(notify).not.toHaveBeenCalled();
    const copy = await call('POST', path + '/duplicate', {}, 201);
    expect(copy.data).toMatchObject({
      status: 'draft',
      is_featured: false,
      slug: 'market-news-copy',
    });
    expect(copy.data).not.toHaveProperty('published_at');
    for (const [action, status] of [
      ['archive', 'archived'],
      ['unarchive', 'draft'],
      ['archive', 'archived'],
    ]) {
      await call('POST', path + '/' + action);
      expect(kvStore.get('article:a')).toMatchObject({
        status,
        published_at: data.article.published_at,
      });
    }
    seed('a', 'published', { published_at: due });
    expect((await call('POST', path + '/unpublish')).data).toMatchObject({
      status: 'draft',
      published_at: due,
    });
    for (const action of ['published', 'archived', 'unpublished']) {
      expect(effects.rebuild).toHaveBeenCalledWith('article_' + action + ':a');
      expect(effects.sync).toHaveBeenCalledWith(expect.any(Object), 'article_' + action);
    }
    expect(effects.sync).toHaveBeenCalledTimes(3);
  });

  it('unlinks tags on permanent deletion but retains the tag and publication history', async () => {
    seed('a', 'published', { published_at: due });
    await call('POST', '/tags', {}, 400);
    const { data: tag } = await call('POST', '/tags', { name: 'Money Matters' }, 201);
    expect(tag.slug).toBe('money-matters');
    const url = path + '/tags/' + tag.id;
    await call('POST', url, {}, 201);
    expect((await call('GET', path + '/tags')).data).toEqual([tag]);
    await call('DELETE', url);
    expect((await call('GET', path + '/tags')).data).toEqual([]);
    await call('POST', url, {}, 201);
    await call('DELETE', path);
    expect(kvStore.has('article:a')).toBe(false);
    expect(kvStore.get('article_deleted:a')).toMatchObject({
      previous_status: 'published',
      published_at: due,
    });
    expect(kvStore.has('article_tag_link:a:' + tag.id)).toBe(false);
    expect(effects.remove).toHaveBeenCalledWith('a', 'article_deleted');
    expect((await call('GET', '/tags')).data).toEqual([tag]);
  });

  it.each([
    ['open', effects.open],
    ['read', effects.read],
  ] as const)('returns only tracking fields to the public %s endpoint', async (event, record) => {
    const url = '/email-engagement/' + event;
    const count = event + 'Count';
    await call('POST', url, {}, 400);
    record.mockResolvedValueOnce(null).mockResolvedValueOnce({
      articleId: 'a',
      email: 'private@example.org',
      [count]: 1,
    });
    expect((await call('POST', url, { token: 'unknown' })).data).toEqual({ tracked: false });
    const response = await request(publications, url, {
      method: 'POST',
      auth: false,
      body: { token: 'valid' },
    });
    expect((await response.json()).data).toEqual({
      tracked: true,
      articleId: 'a',
      [count]: 1,
    });
  });

  it('validates bulk ids and keeps published articles until archived', async () => {
    seed('a', 'published');
    seed('b');
    for (const action of ['bulk-archive', 'bulk-delete'])
      await call('POST', '/articles/' + action, { ids: [] }, 400);
    const ids = ['a', 'b', 'missing'];
    expect((await call('POST', '/articles/bulk-delete', { ids })).data).toEqual({
      kept: ['a'],
      deleted: ['b'],
      notFound: ['missing'],
    });
    expect((await call('POST', '/articles/bulk-archive', { ids })).data.archived).toEqual(['a']);
    expect(kvStore.get('article:a')).toMatchObject({ status: 'archived' });
  });
});

describe('scheduled publishing', () => {
  it.each(['/cron/process-scheduled', '/process-scheduled'])(
    'publishes due items once, respecting opt-outs and isolating delivery failures on %s',
    async (url) => {
      expect((await publications.request(url, { method: 'POST' })).status).toBe(401);
      const schedule = { scheduled_for: due };
      for (const id of ['first', 'second', 'third', 'fourth']) seed(id, 'scheduled', schedule);
      seed('quiet', 'scheduled', { ...schedule, notify_on_publish: false });
      seed('later', 'scheduled', { scheduled_for: '2999-01-01' });
      seed('missing', 'scheduled');
      seed('draft', 'draft', schedule);
      notify
        .mockResolvedValueOnce({ blast, retryJob })
        .mockRejectedValueOnce(new Error('failed'))
        .mockResolvedValueOnce({ blast, retryJob: null })
        .mockResolvedValueOnce({ blast, publishCampaign: { id: 'c', status: 'sent' } });
      notificationService.getArticleNotificationCampaign.mockResolvedValueOnce({
        id: 'c',
        status: 'retrying',
      });
      expect((await call('POST', url)).data.processed).toBe(5);
      expect((await call('POST', url)).data.processed).toBe(0);
      expect(kvStore.get('article:quiet')).toMatchObject({
        status: 'published',
        published_at: due,
      });
      expect(kvStore.get('article:quiet')).not.toHaveProperty('notify_on_publish');
      expect(kvStore.get('article:draft')).toMatchObject({ status: 'draft' });
      expect(kvStore.get('article:later')).toMatchObject({ status: 'scheduled' });
      expect(notify).toHaveBeenCalledTimes(4);
      expect(notify).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'quiet' }));
      expect(
        notificationService.createArticleNotificationQueueFailedCampaign,
      ).toHaveBeenCalledTimes(1);
      // Once for each article published; the trigger itself merges calls close together.
      expect(effects.rebuild).toHaveBeenCalledTimes(5);
      expect(effects.sync).toHaveBeenCalledTimes(5);
    },
  );
});

describe('publication administration', () => {
  it('backfills missing defaults once, imports an export and clears only drafts', async () => {
    const init = async (body = {}) => (await call('POST', '/initialize', body)).data.created;
    expect(await init({ create_default_types: false })).toEqual({ categories: 8, types: 0 });
    expect(await init()).toEqual({ categories: 0, types: 3 });
    expect(await init()).toEqual({ categories: 0, types: 0 });
    const { data } = await call('GET', '/export');
    const category_id = data.data.categories[0].id;
    const type_id = data.data.types[0].id;
    await call(
      'POST',
      '/articles',
      { ...draft, category_id, type_id, status: 'published', is_featured: true },
      201,
    );
    seed();
    const backup = (await call('GET', '/export')).data;
    kvStore.clear();
    await call('POST', '/import', {}, 400);
    expect((await call('POST', '/import', { data: {} })).imported.articles).toBe(0);
    expect((await call('POST', '/import', backup)).imported).toEqual({
      articles: 2,
      categories: 8,
      types: 3,
    });
    expect((await call('GET', '/stats')).data).toMatchObject({
      total: 2,
      featured: 1,
      recent_published: 1,
      by_status: { published: 1, draft: 1 },
      by_category: { [category_id]: 1 },
      by_type: { [type_id]: 1 },
    });
    await call('DELETE', '/maintenance/clear-drafts');
    expect((await call('GET', '/stats')).data.by_status).toMatchObject({ published: 1, draft: 0 });
  });

  it('keeps a deletion record of every cleared draft and says who cleared them', async () => {
    kvStore.set('article:d', { ...draft, id: 'd', status: 'draft' });
    kvStore.set('article:p', { ...draft, id: 'p', status: 'published' });
    kvStore.set('article_tag_link:d:t', { article_id: 'd', tag_id: 't' });
    const { message } = await call('DELETE', '/maintenance/clear-drafts');
    expect(message).toBe('Deleted 1 draft');
    expect([...kvStore.keys()].sort()).toEqual(['article:p', 'article_deleted:d']);
    expect(effects.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'articles_bulk_deleted',
        summary: '1 article(s) deleted in bulk',
      }),
    );
  });

  it('refuses a file with an article that has no id, before anything is written', async () => {
    const data = { categories: [{ id: 'c' }], articles: [{ id: 'a' }, { title: 'No id' }] };
    await call('POST', '/import', { data }, 400);
    expect(kvStore.size).toBe(0);
    await call('POST', '/import', { data: { ...data, articles: [{ id: 'a' }] } });
    expect([...kvStore.keys()].sort()).toEqual(['article:a', 'article_category:c']);
    expect(effects.audit).toHaveBeenCalledTimes(1);
    expect(effects.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'publications_imported' }),
    );
  });

  it('rejects unsupported image uploads and returns the public path only after storage succeeds', async () => {
    const upload = (type: string) =>
      request(publications, '/upload-image', {
        method: 'POST',
        form: multipart([{ name: 'file', filename: 'hero.png', type, value: 'abc' }]),
      });
    effects.listBuckets
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValue({ data: [{ name: 'make-91ed8379-publications' }] });
    effects.createBucket.mockResolvedValue({});
    expect((await upload('application/pdf')).status).toBe(400);
    expect(effects.upload).not.toHaveBeenCalled();
    effects.upload
      .mockResolvedValueOnce({ error: { message: 'offline' } })
      .mockResolvedValueOnce({});
    expect((await upload('image/png')).status).toBe(500);
    const response = await upload('image/png');
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.url).toBe('https://cdn.test/' + data.path);
    expect(effects.upload).toHaveBeenLastCalledWith(
      data.path,
      new Uint8Array([97, 98, 99]),
      expect.objectContaining({ upsert: false }),
    );
  });
});
