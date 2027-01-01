// @vitest-environment node
/**
 * The market news behind the Resources page. The routes are real; the news site
 * and the store are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import { kvStore } from './helpers/contract-harness.ts';
import news from '../rss-proxy.ts';

const FEED = 'https://www.investing.com/rss/news_14.rss';
const load = (url: string) => news.request(`/?url=${encodeURIComponent(url)}`);
const fetchMock = vi.fn();

beforeEach(() => {
  kvStore.clear();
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
