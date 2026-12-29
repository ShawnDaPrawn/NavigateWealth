/**
 * publications-articles-read-routes.ts — the public sees published articles only.
 * ============================================================================
 *
 * The list and by-id reads are public by design (the marketing site shows
 * articles to anonymous visitors), but they returned drafts, scheduled and
 * archived articles to anyone who left out `?status=published` — or asked for
 * `?status=draft`. They now serve published articles to everyone and the rest
 * only to an admin session, which the admin publications module has.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', () => ({
  // A session's role arrives on a test header; no Authorization means no session.
  getAuthContext: async (c: { req: { header: (n: string) => string | undefined } }) => {
    if (!c.req.header('Authorization')) throw new Error('Unauthorized');
    return { role: c.req.header('x-test-role') ?? 'client', userId: 'u1' };
  },
}));

const { getByPrefix, getByPrefixWhereFieldEquals, listByPrefix, get } =
  await import('../kv_store.tsx');
const { kvStore } = await import('./helpers/contract-harness.ts');
const routes = (await import('../publications-articles-read-routes.ts')).default;
const { toPublicArticle } = await import('../publications-route-helpers.ts');

const seed = (id: string, status: string) =>
  kvStore.set(`article:${id}`, {
    id,
    status,
    title: `Article ${id}`,
    created_at: '2026-09-01T00:00:00.000Z',
  });

const ids = async (res: Response) =>
  ((await res.json()) as { data: Array<{ id: string }> }).data.map((a) => a.id).sort();

const ADMIN = { Authorization: 'Bearer t', 'x-test-role': 'admin' };
const CLIENT = { Authorization: 'Bearer t', 'x-test-role': 'client' };

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  seed('pub', 'published');
  seed('draft', 'draft');
  seed('sched', 'scheduled');
  seed('old', 'archived');
});

describe('GET /articles', () => {
  it.each([
    ['no status, no session', '/articles', {}],
    ['?status=draft, no session', '/articles?status=draft', {}],
    ['?status=draft, client session', '/articles?status=draft', CLIENT],
  ])('serves only published articles: %s', async (_label, path, headers) => {
    const res = await routes.request(path, { headers });
    expect(res.status).toBe(200);
    expect(await ids(res)).toEqual(['pub']);
  });

  it('serves an admin everything, or the status they ask for', async () => {
    expect(await ids(await routes.request('/articles', { headers: ADMIN }))).toEqual([
      'draft',
      'old',
      'pub',
      'sched',
    ]);
    expect(await ids(await routes.request('/articles?status=draft', { headers: ADMIN }))).toEqual([
      'draft',
    ]);
  });
});

describe('GET /articles/:id', () => {
  it('serves a published article to anyone', async () => {
    expect((await routes.request('/articles/pub')).status).toBe(200);
  });

  it.each(['draft', 'sched', 'old'])(
    '404s unpublished "%s" without an admin session',
    async (id) => {
      expect((await routes.request(`/articles/${id}`)).status).toBe(404);
      expect((await routes.request(`/articles/${id}`, { headers: CLIENT })).status).toBe(404);
    },
  );

  it('serves an unpublished article to an admin', async () => {
    expect((await routes.request('/articles/draft', { headers: ADMIN })).status).toBe(200);
  });
});

/**
 * Article records carry the research pipeline's working notes. Until 2026-11
 * every public read returned them, so anyone could read the notes, source
 * URLs and relevance score behind each published article.
 */
describe('public reads return public fields only', () => {
  const PRIVATE_FIELDS = {
    last_edited_by: 'auto:claude_daily_research',
    author_id: 'admin-user-id',
    scheduled_for: null,
    notify_on_publish: true,
    internal_research_notes: 'Lead was a trade-press article.',
    internal_source_url: 'https://example.com/source',
    internal_relevance_score: 72,
  };
  const PUBLIC_FIELDS = {
    id: 'pub',
    slug: 'pub-slug',
    status: 'published',
    title: 'Article pub',
    excerpt: 'The excerpt.',
    body: '<p>The body.</p>',
    press_category: 'company_news',
    published_at: '2026-09-02T00:00:00.000Z',
  };

  beforeEach(() => {
    kvStore.set('article:pub', {
      ...PUBLIC_FIELDS,
      ...PRIVATE_FIELDS,
      created_at: '2026-09-01T00:00:00.000Z',
    });
  });

  const recordFrom = async (res: Response) => {
    const { data } = (await res.json()) as { data: unknown };
    return (Array.isArray(data) ? data.find((a) => a.id === 'pub') : data) as Record<
      string,
      unknown
    >;
  };

  it.each([
    ['the public site list', '/articles?status=published', {}],
    ['a list with no status', '/articles', {}],
    ['a client session', '/articles', CLIENT],
    // A published-only list is never auth-checked, so even an admin gets the
    // public view there. The admin module lists without a status filter.
    ['an admin asking for published only', '/articles?status=published', ADMIN],
    ['a read by id', '/articles/pub', {}],
    ['a client read by id', '/articles/pub', CLIENT],
    ['a read by slug', '/articles/by-slug/pub-slug', {}],
    ['the legacy slug read', '/articles/slug/pub-slug', ADMIN],
  ])('%s', async (_label, path, headers) => {
    const res = await routes.request(path, { headers });
    expect(res.status).toBe(200);

    const record = await recordFrom(res);
    expect(record).toMatchObject(PUBLIC_FIELDS);
    for (const field of Object.keys(PRIVATE_FIELDS)) {
      expect(record).not.toHaveProperty(field);
    }
  });

  it.each([
    ['the unfiltered list', '/articles'],
    ['a read by id', '/articles/pub'],
  ])('an admin session still gets the whole record from %s', async (_label, path) => {
    const record = await recordFrom(await routes.request(path, { headers: ADMIN }));
    expect(record).toMatchObject({ ...PUBLIC_FIELDS, ...PRIVATE_FIELDS });
  });

  it.each([
    ['a visitor', '/articles?status=published&view=cards', {}],
    ['an admin', '/articles?view=cards', ADMIN],
  ])('gives %s a list of cards without the texts', async (_who, path, headers) => {
    const record = await recordFrom(await routes.request(path, { headers }));
    const { body: _body, ...card } = PUBLIC_FIELDS;
    expect(record).toMatchObject(card);
    expect(record).not.toHaveProperty('body');
    expect(record).not.toHaveProperty('internal_research_notes');
  });

  it('keeps a field nobody has declared public private by default', () => {
    expect(
      toPublicArticle({ id: 'x', title: 'T', internal_next_idea: 'n', some_new_field: 1 }),
    ).toEqual({ id: 'x', title: 'T' });
  });
});

describe('article read volume and response compatibility', () => {
  beforeEach(() => {
    kvStore.set('article_category:c', { id: 'c', name: 'News', slug: 'news' });
    kvStore.set('article_type:t', { id: 't', name: 'Opinion', slug: 'opinion' });
    for (const [id, status, featured, day] of [
      ['a', 'published', true, '02'],
      ['b', 'published', true, '04'],
      ['c', 'published', false, '05'],
      ['d', 'draft', true, '06'],
      ['e', 'published', 'true', '07'],
    ] as const) {
      kvStore.set('article:' + id, {
        id,
        title: 'Article ' + id,
        slug: 'story-' + id,
        status,
        category_id: 'c',
        type_id: 't',
        is_featured: featured,
        published_at: '2026-10-' + day + 'T00:00:00Z',
        internal_research_notes: 'Private',
      });
    }
  });

  it('asks for featured candidates and still checks status and strict boolean membership', async () => {
    const response = await routes.request('/articles?is_featured=true&limit=1');
    expect(await response.json()).toEqual({
      success: true,
      data: [expect.objectContaining({ id: 'b', category_name: 'News', type_slug: 'opinion' })],
      pagination: { page: 1, limit: 1, total: 2, total_pages: 2 },
    });
    expect(getByPrefixWhereFieldEquals).toHaveBeenCalledWith('article:', 'is_featured', 'true');
    expect(getByPrefix).not.toHaveBeenCalledWith('article:');
    expect(await ids(await routes.request('/articles?is_featured=true&page=2&limit=1'))).toEqual([
      'a',
    ]);
    expect(
      await ids(await routes.request('/articles?is_featured=true', { headers: ADMIN })),
    ).toEqual(['a', 'b', 'd']);
  });

  it('limits a public read to published candidates before search, ordering and pagination', async () => {
    const response = await routes.request(
      '/articles?status=draft&type_id=t&category_id=c&search=ARTICLE&page=2&limit=2',
      { headers: CLIENT },
    );
    const { data, pagination } = await response.json();
    expect(data.map((a: { id: string }) => a.id)).toEqual(['b', 'a']);
    expect(data[0]).not.toHaveProperty('internal_research_notes');
    expect(pagination).toEqual({ page: 2, limit: 2, total: 4, total_pages: 2 });
    expect(getByPrefixWhereFieldEquals).toHaveBeenCalledWith('article:', 'status', 'published');
    expect(getByPrefix).not.toHaveBeenCalledWith('article:');
  });

  it.each(['slug', 'by-slug'])(
    'looks up just the requested slug and its labels via /%s',
    async (route) => {
      const res = await routes.request('/articles/' + route + '/story-b');
      expect(await res.json()).toMatchObject({
        success: true,
        data: {
          id: 'b',
          category_name: 'News',
          category_slug: 'news',
          type_name: 'Opinion',
          type_slug: 'opinion',
        },
      });
      expect(getByPrefixWhereFieldEquals).toHaveBeenCalledWith('article:', 'slug', 'story-b');
      expect(getByPrefix).not.toHaveBeenCalled();
      expect(listByPrefix).not.toHaveBeenCalled();
      expect(get).toHaveBeenCalledWith('article_category:c');
      expect(get).toHaveBeenCalledWith('article_type:t');
    },
  );

  it('shows the published article when a draft has taken its address', async () => {
    // The draft is read first, as a key that sorts before the other's is.
    const live = kvStore.get('article:b');
    kvStore.delete('article:b');
    kvStore.set('article:a-draft', { id: 'a-draft', slug: 'story-b', status: 'draft' });
    kvStore.set('article:b', live);
    const res = await routes.request('/articles/by-slug/story-b');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ data: { id: 'b' } });
  });

  it.each(['story-d', 'missing'])(
    'skips label reads for an unpublished or missing slug %s',
    async (slug) => {
      const res = await routes.request('/articles/slug/' + slug, { headers: ADMIN });
      expect(res.status).toBe(404);
      expect(get).not.toHaveBeenCalled();
      expect(listByPrefix).not.toHaveBeenCalled();
      expect(getByPrefix).not.toHaveBeenCalled();
    },
  );

  it('keeps labels beyond the first dictionary page', async () => {
    for (let i = 0; i < 105; i++) {
      kvStore.set('article_category:' + i, { id: String(i), name: 'Other', slug: 'other-' + i });
    }
    const res = await routes.request('/articles?is_featured=true&limit=1');
    expect(await res.json()).toMatchObject({ data: [{ id: 'b', category_name: 'News' }] });
    expect(listByPrefix).toHaveBeenCalledTimes(3);
  });

  it('uses the same default labels for missing references on both reads', async () => {
    kvStore.delete('article_category:c');
    kvStore.delete('article_type:t');
    const detail = await routes.request('/articles/by-slug/story-b');
    const page = await routes.request('/articles?is_featured=true&limit=1');
    const { data } = await detail.json();
    expect(data).toMatchObject({
      category_name: 'Uncategorized',
      category_slug: 'uncategorized',
      type_name: 'Article',
      type_slug: 'article',
    });
    expect((await page.json()).data).toEqual([data]);
  });

  it('propagates a database failure instead of falling back to a full read', async () => {
    vi.mocked(getByPrefixWhereFieldEquals).mockRejectedValueOnce(new Error('offline'));
    expect((await routes.request('/articles?status=published')).status).toBe(500);
    expect(getByPrefix).not.toHaveBeenCalled();
  });
});
