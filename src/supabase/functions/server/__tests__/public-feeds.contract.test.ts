// @vitest-environment node
/**
 * The market news behind the Resources page, and the sitemap search engines
 * read. The routes are real; the news site, the store and the public file are
 * stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const site = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return { published: [] as string[] };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return { requireAdmin: makeRoleGate(['admin'], 'ADMIN') };
});
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    storage: {
      listBuckets: async () => ({ data: [] }),
      createBucket: async () => ({ error: null }),
      from: () => ({
        upload: async (_path: string, bytes: Uint8Array) => {
          site.published.push(new TextDecoder().decode(bytes));
          return { error: null };
        },
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `https://files.example.com/${path}` },
        }),
      }),
    },
  }),
}));

import { kvStore, request } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import news from '../rss-proxy.ts';
import sitemap from '../sitemap.ts';

const FEED = 'https://www.investing.com/rss/news_14.rss';
const load = (url: string) => news.request(`/?url=${encodeURIComponent(url)}`);
const fetchMock = vi.fn();

beforeEach(() => {
  kvStore.clear();
  site.published.length = 0;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('market news', () => {
  it('gives each story as a person reads it, with its picture', async () => {
    fetchMock.mockResolvedValue(
      new Response(`<rss><channel><title>Economy</title>
        <item><title><![CDATA[Rand &#38; gold up &#128200;]]></title>
          <link>https://www.investing.com/a</link><pubDate>Mon, 01 Jun 2026 08:00:00 GMT</pubDate>
          <enclosure url="https://img.example.com/a.jpg" type="image/jpeg"/></item>
        <item><title>Bank&#x2019;s rate &ndash; held</title><link>https://www.investing.com/b</link>
          <description>&lt;b&gt;Unchanged&lt;/b&gt;</description></item>
      </channel></rss>`),
    );
    const res = await load(FEED);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      status: 'ok',
      feed: { title: 'Economy' },
      items: [
        { title: 'Rand & gold up 📈', enclosure: { link: 'https://img.example.com/a.jpg' } },
        { title: 'Bank’s rate – held', author: 'Investing.com' },
      ],
    });
  });

  it('keeps the other stories when one holds a character that does not exist', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        '<item><title>First</title></item><item><title>Odd &#99999999;</title></item><item><title>Last</title></item>',
      ),
    );
    const { items } = (await (await load(FEED)).json()) as { items: Array<{ title: string }> };
    expect(items.map((item) => item.title)).toEqual([
      'First',
      expect.stringContaining('Odd'),
      'Last',
    ]);
  });

  it.each(['https://news.example.com/feed', 'http://169.254.169.254/latest', 'not a link'])(
    'does not fetch %s for anybody',
    async (url) => {
      expect((await load(url)).status).toBe(403);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('does not let the news site send it on to our own network', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8000/' } }),
    );
    expect((await load(FEED)).status).toBe(500);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([FEED]);
  });

  it('passes on that the news site failed', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 503 }));
    expect((await load(FEED)).status).toBe(503);
    fetchMock.mockRejectedValueOnce(new Error('timed out'));
    expect((await load(FEED)).status).toBe(500);
  });
});

describe('the sitemap', () => {
  beforeEach(() => {
    kvStore.set('article:1', {
      slug: 'tax-year-end',
      status: 'published',
      updated_at: '2026-02-10',
    });
    kvStore.set('article:2', { slug: 'not-ready', status: 'draft' });
  });

  it('lists the pages and the published articles', async () => {
    const res = await sitemap.request('/xml');
    expect(res.headers.get('Content-Type')).toContain('application/xml');
    const xml = await res.text();
    expect(xml).toContain('/resources/article/tax-year-end</loc>\n    <lastmod>2026-02-10<');
    expect(xml).toContain('/retirement-planning</loc>');
    expect(xml).not.toContain('not-ready');
  });

  it('is published by an admin, and by nobody else', async () => {
    expect((await sitemap.request('/publish', { method: 'POST' })).status).toBe(401);
    expect((await request(sitemap, '/publish', { method: 'POST', as: 'client' })).status).toBe(403);
    expect(site.published).toEqual([]);
    const res = await request(sitemap, '/publish', { method: 'POST' });
    expect(await res.json()).toMatchObject({ success: true });
    expect(site.published).toEqual([expect.stringContaining('tax-year-end')]);
  });

  it('is not replaced by one without articles when they could not be read', async () => {
    vi.mocked(kv.getByPrefix).mockRejectedValueOnce(new Error('store offline'));
    expect((await sitemap.request('/xml')).status).toBe(500);
    vi.mocked(kv.getByPrefix).mockRejectedValueOnce(new Error('store offline'));
    expect((await request(sitemap, '/publish', { method: 'POST' })).status).toBe(500);
    expect(site.published).toEqual([]);
  });
});
