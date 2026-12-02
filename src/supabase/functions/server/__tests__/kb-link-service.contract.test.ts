/**
 * Keeping a linked knowledge entry's copy of another site's page current
 * (`kb-link-service.ts`). KV, the logger and fetch (both the page and the
 * embeddings API) are mocked; the KB service and the index are real.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import { kvStore } from './helpers/contract-harness.ts';

(globalThis as unknown as { Deno: { env: { get: (k: string) => string | undefined } } }).Deno = {
  env: { get: (k: string) => (k === 'OPENAI_API_KEY' ? 'sk-test' : undefined) },
};

const { isRefreshDue, refreshLinkEntry, refreshDueLinks } = await import('../kb-link-service.ts');
const { createEntry, getEntry } = await import('../kb-service.ts');
const { retrieveContext } = await import('../vasco-rag-service.ts');

const DAY = 24 * 60 * 60 * 1000;
let pageHtml = '';
let pageStatus = 200;

const fetchMock = vi.fn(async (url: string, init?: { body?: string }) => {
  if (String(url).includes('api.openai.com')) {
    const { input } = JSON.parse(init!.body!) as { input: string[] };
    return new Response(
      JSON.stringify({
        data: input.map((t, index) => ({
          index,
          embedding: [t.toLowerCase().includes('bracket') ? 1 : 0, 1],
        })),
      }),
    );
  }
  return new Response(pageHtml, { status: pageStatus, headers: { 'content-type': 'text/html' } });
});
globalThis.fetch = fetchMock as unknown as typeof fetch;

function tablesPage(rate: string) {
  return `<html><head><title>Rates of tax</title></head><body><main><h1>Rates of tax</h1>
  <table><tr><td>First bracket</td><td>${rate} of taxable income</td></tr></table>
  <p>${'The brackets apply to the 2027 year of assessment for individuals. '.repeat(5)}</p></main></body></html>`;
}

async function linkEntry(overrides: Record<string, unknown> = {}) {
  return await createEntry(
    {
      title: 'SARS rates of tax',
      type: 'link',
      content: 'First bracket | 18% of taxable income',
      category: 'Tax Planning',
      tags: [],
      agentScope: 'all',
      priority: 5,
      status: 'active',
      sourceUrl: 'https://www.sars.gov.za/tax-rates/',
      refreshIntervalDays: 30,
      ...overrides,
    },
    'admin',
    { lastFetchedAt: new Date(Date.now() - 40 * DAY).toISOString(), fetchStatus: 'ok' },
  );
}

beforeEach(() => {
  kvStore.clear();
  fetchMock.mockClear();
  pageStatus = 200;
  pageHtml = tablesPage('18%');
});

describe('isRefreshDue', () => {
  const base = {
    id: 'kb_1',
    title: 't',
    type: 'link' as const,
    status: 'active' as const,
    content: '',
    category: '',
    tags: [],
    agentScope: 'all' as const,
    priority: 5,
    sourceUrl: 'https://example.com/',
    refreshIntervalDays: 30,
    createdBy: 'a',
    createdAt: '',
    updatedAt: '',
  };
  const now = Date.parse('2026-12-02T00:00:00Z');

  it('is due once the interval has passed, not before', () => {
    expect(
      isRefreshDue({ ...base, lastFetchedAt: new Date(now - 31 * DAY).toISOString() }, now),
    ).toBe(true);
    expect(
      isRefreshDue({ ...base, lastFetchedAt: new Date(now - 29 * DAY).toISOString() }, now),
    ).toBe(false);
  });

  it('retries a failed fetch after a day, not after the full interval', () => {
    const failed = { ...base, fetchStatus: 'error' as const };
    expect(
      isRefreshDue({ ...failed, lastFetchedAt: new Date(now - 2 * DAY).toISOString() }, now),
    ).toBe(true);
    expect(
      isRefreshDue({ ...failed, lastFetchedAt: new Date(now - DAY / 2).toISOString() }, now),
    ).toBe(false);
  });

  it('never for drafts, manual-only links, or entries that are not links', () => {
    const old = new Date(now - 400 * DAY).toISOString();
    expect(isRefreshDue({ ...base, status: 'draft', lastFetchedAt: old }, now)).toBe(false);
    expect(isRefreshDue({ ...base, refreshIntervalDays: 0, lastFetchedAt: old }, now)).toBe(false);
    expect(isRefreshDue({ ...base, type: 'article', lastFetchedAt: old }, now)).toBe(false);
  });
});

describe('refreshLinkEntry', () => {
  it('stores the new text when the page changed and makes it retrievable', async () => {
    const entry = await linkEntry();
    pageHtml = tablesPage('19%');

    const r = await refreshLinkEntry(entry);
    expect(r).toMatchObject({ ok: true, changed: true });
    expect(r.entry.content).toContain('First bracket | 19% of taxable income');
    expect(r.entry.fetchStatus).toBe('ok');
    expect(Date.parse(r.entry.lastFetchedAt!)).toBeGreaterThan(Date.now() - 60_000);

    const [hit] = await retrieveContext('which bracket?');
    expect(hit.text).toContain('19%');
    expect(hit.sourceUrl).toBe('https://www.sars.gov.za/tax-rates/');
  });

  it('keeps the previous copy in use and records why when the site fails', async () => {
    const entry = await linkEntry();
    pageStatus = 503;

    const r = await refreshLinkEntry(entry);
    expect(r).toMatchObject({ ok: false, changed: false, error: 'The site answered 503.' });
    const stored = await getEntry(entry.id);
    expect(stored).toMatchObject({
      content: 'First bracket | 18% of taxable income',
      fetchStatus: 'error',
      fetchError: 'The site answered 503.',
    });
  });

  it('an unchanged page costs no embedding call on the second refresh', async () => {
    const entry = await linkEntry();
    await refreshLinkEntry(entry);
    const embedCalls = () =>
      fetchMock.mock.calls.filter(([u]) => String(u).includes('api.openai.com')).length;
    const before = embedCalls();

    const again = await refreshLinkEntry((await getEntry(entry.id))!);
    expect(again).toMatchObject({ ok: true, changed: false });
    expect(embedCalls()).toBe(before);
  });
});

describe('a refresh whose new text cannot be indexed', () => {
  it('is reported, and recorded so it is retried tomorrow rather than in a month', async () => {
    const entry = await linkEntry();
    pageHtml = tablesPage('19%');
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: { body?: string }) =>
      String(url).includes('api.openai.com')
        ? new Response('down', { status: 503 })
        : original(url, init),
    );

    const r = await refreshLinkEntry(entry);
    fetchMock.mockImplementation(original);

    expect(r.ok).toBe(true);
    expect(r.index).toMatchObject({ indexed: false });
    expect(r.entry.fetchStatus).toBe('error');
    expect(r.entry.fetchError).toMatch(/^Fetched, but could not be indexed/);
    expect(isRefreshDue(r.entry, Date.now() + 25 * 60 * 60 * 1000)).toBe(true);
  });
});

describe('refreshDueLinks — the scheduled job', () => {
  it('refreshes only due entries, a bounded number per call, and says how many are left', async () => {
    for (let i = 0; i < 3; i++) await linkEntry({ title: `due ${i}` });
    await createEntry(
      {
        title: 'fresh',
        type: 'link',
        content: 'x',
        category: '',
        tags: [],
        agentScope: 'all',
        priority: 5,
        status: 'active',
        sourceUrl: 'https://example.com/fresh',
        refreshIntervalDays: 30,
      },
      'admin',
      { lastFetchedAt: new Date().toISOString(), fetchStatus: 'ok' },
    );

    const run = await refreshDueLinks(2);
    expect(run).toMatchObject({ refreshed: 2, failed: 0, remaining: 1 });
    const pageFetches = fetchMock.mock.calls.filter(([u]) => !String(u).includes('api.openai.com'));
    expect(pageFetches.map(([u]) => u)).not.toContain('https://example.com/fresh');

    expect(await refreshDueLinks(2)).toMatchObject({ refreshed: 1, remaining: 0 });
    expect(await refreshDueLinks(2)).toMatchObject({ refreshed: 0, remaining: 0 });
  });
});
