import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  byItself,
  kvStore,
  multipart,
  request,
  type RequestOptions,
} from './helpers/contract-harness.ts';
import { seedAuthUser, USER_ID } from './helpers/auth-routes-harness.ts';
import resources from '../resources-routes.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/auth-routes-harness.ts')).makeSupabaseMock(),
);
const record = vi.hoisted(() => vi.fn());
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record } }));

const app = byItself(resources);

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  seedAuthUser();
  record.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllGlobals());

async function call(path: string, options: RequestOptions = {}, status = 200) {
  const res = await request(app, path, options);
  const json = await res.json();
  expect(res.status, JSON.stringify(json)).toBe(status);
  return json;
}

const scenarios = '/calculators/retirement/scenarios';
const scenario = {
  name: 'Base',
  inputs: { currentAge: 38, retirementAge: 65, monthlyContribution: 2500 },
};

describe('staff resource library', () => {
  it('preserves a published original when editing its copy and requires a super admin to delete it', async () => {
    const input = { title: 'Savings guide', category: 'Investments' };
    const { resource } = await call('/', { method: 'POST', body: input });
    const path = '/' + resource.id;
    const published = await call(path + '/status', {
      method: 'PATCH',
      body: { status: 'published' },
    });
    expect(published.resource).toMatchObject({ ...input, id: resource.id, status: 'published' });
    const { resource: copy } = await call(path + '/duplicate', { method: 'POST' });
    expect(copy.id).not.toBe(resource.id);
    expect(copy).toMatchObject({ title: 'Copy of Savings guide', status: 'draft' });
    const copyPath = '/' + copy.id;
    const revised = await call(copyPath, { method: 'PUT', body: { title: 'Savings FAQs' } });
    expect(revised.resource).toMatchObject({
      id: copy.id,
      category: input.category,
      title: 'Savings FAQs',
    });
    const denied = await call(copyPath, { method: 'DELETE' }, 403);
    expect(denied.code).toBe('FORBIDDEN_SUPER_ADMIN');
    expect((await call('/?category=Investments')).resources).toEqual(
      expect.arrayContaining([published.resource, revised.resource]),
    );
    seedAuthUser({ role: 'super_admin', id: 'reviewer' });
    await call(copyPath, { method: 'DELETE' });
    expect((await call('/')).resources).toEqual([published.resource]);
    expect(
      record.mock.calls.map(([event]) => [event.action, event.actorId, event.entityId]),
    ).toEqual([
      ['resource_created', USER_ID, resource.id],
      ['resource_status_changed', USER_ID, resource.id],
      ['resource_duplicated', USER_ID, copy.id],
      ['resource_updated', USER_ID, copy.id],
      ['resource_deleted', 'reviewer', copy.id],
    ]);
  });

  it.each([
    ['POST', '/', { title: '' }],
    ['PUT', '/guide', { tags: Array(21).fill('tag') }],
    ['PATCH', '/guide/status', { status: 'retired' }],
    ['POST', scenarios, { clientId: 'alice', scenario: { ...scenario, monthlyContribution: -1 } }],
  ] as const)(
    'rejects invalid input on %s %s before storing or auditing it',
    async (method, path, body) => {
      await call(path, { method, body }, 400);
      expect(kvStore.size).toBe(0);
      expect(record).not.toHaveBeenCalled();
    },
  );

  it('filters training by title and category and separates knowledge articles from training links', async () => {
    kvStore.set('resource:a', {
      id: 'a',
      title: 'Investment basics',
      category: 'Training',
      fileUrl: 'guide.pdf',
    });
    kvStore.set('resource:b', { id: 'b', title: 'Planning', category: 'Training' });
    kvStore.set('resource:c', { id: 'c', title: 'Investment rates', category: 'Knowledge Base' });
    expect(await call('/training?search=INVEST&category=Training')).toMatchObject([
      { id: 'a', type: 'document', url: 'guide.pdf' },
    ]);
    expect(await call('/training?search=planning')).toMatchObject([{ id: 'b', type: 'video' }]);
    expect(await call('/knowledge')).toMatchObject([{ id: 'c', title: 'Investment rates' }]);
  });

  it('keeps two clients’ retirement scenarios independent through creation, listing and deletion', async () => {
    const saved = await call(scenarios, {
      method: 'POST',
      body: { clientId: 'alice', ...scenario },
    });
    const other = await call(scenarios, { method: 'POST', body: { clientId: 'bob', ...scenario } });
    expect(saved.scenario).toMatchObject({
      id: expect.any(String),
      clientId: 'alice',
      ...scenario,
    });
    expect(await call(scenarios + '/alice')).toEqual({ scenarios: [saved.scenario] });
    await call(scenarios + '/alice/' + saved.scenario.id, { method: 'DELETE' });
    expect(await call(scenarios + '/alice')).toEqual({ scenarios: [] });
    expect(await call(scenarios + '/bob')).toEqual({ scenarios: [other.scenario] });
  });
});

describe('resource upload request validation', () => {
  it.each([
    ['no files', { files: [], password: 'abcd' }, /files array/i],
    [
      'too many files',
      { files: Array(21).fill({ name: 'book.pdf' }), password: 'abcd' },
      /maximum of 20/i,
    ],
    ['a short password', { files: [{ name: 'book.pdf' }], password: 'abc' }, /password/i],
  ] as const)('rejects an archive with %s', async (_reason, body, error) => {
    expect((await call('/zip-encrypt', { method: 'POST', body }, 400)).error).toMatch(error);
  });

  it('requires binary content for a multipart upload', async () => {
    const form = multipart([
      { name: 'runId', value: 'batch' },
      { name: 'index', value: '0' },
      { name: 'chunk', value: 'text' },
    ]);
    expect(await call('/zip-encrypt/upload-chunk', { method: 'POST', form }, 400)).toEqual({
      error: 'Chunk is required',
    });
  });
});

describe('market news feed', () => {
  const url = 'https://za.investing.com/rss/news.rss';
  const path = '/rss-proxy?url=' + encodeURIComponent(url);

  it('returns parsed items and a matching count to anonymous readers', async () => {
    const xml = `<rss><channel>
      <item><title>  Market news </title><link>https://example.org/story</link>
      <description><![CDATA[Rate update]]></description><guid isPermaLink="false">A1</guid>
      <pubDate>Mon, 11 May 2026 06:30:00 GMT</pubDate></item>
      <item><title>Second item</title></item>
    </channel></rss>`;
    const fetchFeed = vi.fn().mockResolvedValue(new Response(xml));
    vi.stubGlobal('fetch', fetchFeed);
    expect(await call(path, { auth: false })).toEqual({
      count: 2,
      items: [
        {
          title: 'Market news',
          link: 'https://example.org/story',
          description: 'Rate update',
          guid: 'A1',
          pubDate: 'Mon, 11 May 2026 06:30:00 GMT',
        },
        { title: 'Second item', link: '', description: '', guid: '', pubDate: '' },
      ],
    });
    expect(fetchFeed).toHaveBeenCalledExactlyOnceWith(url, expect.any(Object));
  });

  it('does not let the news site send it on to our own network', async () => {
    const fetchFeed = vi
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8000/' } }),
      );
    vi.stubGlobal('fetch', fetchFeed);
    await call(path, { auth: false }, 500);
    expect(fetchFeed.mock.calls.map(([asked]) => asked)).toEqual([url]);
  });

  it('reports a missing feed before fetching, and distinguishes upstream status from transport failure', async () => {
    const fetchFeed = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockRejectedValueOnce(new Error('unreachable'));
    vi.stubGlobal('fetch', fetchFeed);
    await call('/rss-proxy', { auth: false }, 400);
    expect(fetchFeed).not.toHaveBeenCalled();
    expect(await call(path, { auth: false }, 503)).toMatchObject({ code: 'RSS_FETCH_ERROR' });
    expect(await call(path, { auth: false }, 500)).toMatchObject({
      code: 'RSS_FETCH_ERROR',
      error: 'Failed to fetch RSS feed',
    });
  });
});
