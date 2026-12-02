/**
 * Contract tests for the Vasco knowledge index (`vasco-rag-service.ts`).
 *
 * The bug these guard: Knowledge Base entries were written to KV and read by
 * nothing, so an admin could "seed" Vasco all day and it never picked any of
 * it up. The index now holds both published articles and live KB entries, and
 * a KB write syncs into it immediately. Only the IO boundary is mocked — KV,
 * the logger and the OpenAI embeddings call. Embeddings are keyword-based
 * one-hot vectors so similarity is exact: a matching topic scores 1, a
 * non-matching one 0 (below the 0.3 floor).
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

const {
  indexAllArticles,
  syncKnowledgeEntry,
  removeKnowledgeEntryFromIndex,
  syncArticle,
  removeArticleFromIndex,
  retrieveContext,
  getIndexStatus,
  clearArticleIndex,
  knowledgeEntryToText,
} = await import('../vasco-rag-service.ts');

// ── Embeddings stand-in ──────────────────────────────────────────────────────
const TOPICS = ['tfsa', 'retirement', 'medical', 'estate'] as const;
function embed(text: string): number[] {
  const lower = text.toLowerCase();
  const vec = TOPICS.map((t) => (lower.includes(t) ? 1 : 0));
  return vec.some(Boolean) ? vec : [0, 0, 0, 0, 1];
}

const fetchMock = vi.fn();
globalThis.fetch = fetchMock as unknown as typeof fetch;

function embeddingsWork() {
  fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
    const { input } = JSON.parse(init.body) as { input: string[] };
    return {
      ok: true,
      json: async () => ({ data: input.map((t, index) => ({ index, embedding: embed(t) })) }),
    };
  });
}

function embeddingsDown() {
  fetchMock.mockResolvedValue({ ok: false, status: 503, text: async () => 'down' });
}

// ── Fixtures ─────────────────────────────────────────────────────────────────
const LONG_BODY = '<p>' + 'A TFSA lets you save R36,000 a year tax free. '.repeat(5) + '</p>';

function article(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'art-tfsa',
    title: 'Understanding TFSA limits',
    slug: 'understanding-tfsa',
    status: 'published',
    body: LONG_BODY,
    excerpt: 'TFSA basics',
    ...overrides,
  };
}

function kbEntry(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'kb_1',
    title: 'Retirement annuity contribution rule',
    type: 'qa' as const,
    status: 'active' as const,
    content: '',
    question: 'How much of my income can I put into a retirement annuity?',
    answer: 'Up to 27.5% of the greater of remuneration or taxable income, capped at R350,000.',
    category: 'Retirement',
    tags: ['ra'],
    agentScope: 'all' as const,
    priority: 5,
    createdBy: 'admin',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Put a KB entry into KV the way kb-service does (entry + index of ids). */
function seedKbEntries(entries: ReturnType<typeof kbEntry>[]) {
  for (const e of entries) kvStore.set(`ai:kb:${e.id}`, e);
  kvStore.set('ai:kb:index', { entryIds: entries.map((e) => e.id), updatedAt: 'x' });
}

beforeEach(() => {
  kvStore.clear();
  fetchMock.mockReset();
  embeddingsWork();
});

// ============================================================================

describe('knowledge base entries reach the index', () => {
  it('a live entry is retrievable immediately after syncKnowledgeEntry', async () => {
    const result = await syncKnowledgeEntry(kbEntry());
    expect(result).toEqual({ indexed: true, chunkCount: 1 });

    // Stored under the kb: key segment so it can never collide with an article id,
    // with its own metadata row so concurrent syncs never overwrite each other.
    expect(kvStore.has('vasco:src:kb:kb_1')).toBe(true);
    expect(kvStore.has('vasco:emb:kb:kb_1:0')).toBe(true);
    expect(kvStore.has('vasco:chunk:kb:kb_1:0')).toBe(true);

    const hits = await retrieveContext('what is the retirement annuity limit?');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      sourceType: 'kb',
      sourceId: 'kb_1',
      articleTitle: 'Retirement annuity contribution rule',
      articleSlug: '',
    });
    expect(hits[0].text).toContain('27.5%');
  });

  it('the Q&A text puts the question first so a matching question scores high', () => {
    const text = knowledgeEntryToText(kbEntry());
    expect(text.startsWith('Retirement annuity contribution rule')).toBe(true);
    expect(text).toContain('Question: How much of my income');
    expect(text).toContain('Answer: Up to 27.5%');
  });

  it('turning a live entry into a draft removes it from the index', async () => {
    await syncKnowledgeEntry(kbEntry());
    const result = await syncKnowledgeEntry(kbEntry({ status: 'draft' }));
    expect(result).toEqual({ indexed: false, chunkCount: 0 });

    expect(kvStore.has('vasco:emb:kb:kb_1:0')).toBe(false);
    expect(await retrieveContext('retirement annuity limit')).toEqual([]);
  });

  it('re-syncing an edited entry replaces its old chunks rather than stacking them', async () => {
    await syncKnowledgeEntry(kbEntry());
    await syncKnowledgeEntry(kbEntry({ answer: 'Updated answer about retirement: 27.5%.' }));

    const status = await getIndexStatus();
    expect(status.kbEntries).toHaveLength(1);
    expect(status.totalChunks).toBe(1);

    const [hit] = await retrieveContext('retirement');
    expect(hit.text).toContain('Updated answer');
  });

  it('deleting an entry drops it from the index', async () => {
    await syncKnowledgeEntry(kbEntry());
    await removeKnowledgeEntryFromIndex('kb_1');
    expect(kvStore.has('vasco:chunk:kb:kb_1:0')).toBe(false);
    expect((await getIndexStatus()).kbEntries).toEqual([]);
  });

  it('an entry scoped to one agent is invisible to the others', async () => {
    await syncKnowledgeEntry(kbEntry({ agentScope: ['vasco-authenticated'] }));

    expect(await retrieveContext('retirement', { agentId: 'vasco-public' })).toEqual([]);
    expect(await retrieveContext('retirement', { agentId: 'vasco-authenticated' })).toHaveLength(1);
    // No agent given (legacy caller) → not filtered.
    expect(await retrieveContext('retirement')).toHaveLength(1);
  });

  it('priority nudges a KB entry above an equally similar article', async () => {
    await syncArticle(
      article({
        id: 'art-ra',
        slug: 'ra',
        title: 'Retirement annuities',
        body: '<p>' + 'Retirement annuity basics. '.repeat(6) + '</p>',
      }),
    );
    await syncKnowledgeEntry(kbEntry({ priority: 10 }));

    const hits = await retrieveContext('retirement');
    expect(hits.map((h) => h.sourceType)).toEqual(['kb', 'article']);
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
  });

  it('propagates an embedding failure so the route can report it (the entry itself is kept by the caller)', async () => {
    embeddingsDown();
    await expect(syncKnowledgeEntry(kbEntry())).rejects.toThrow(/Embedding generation failed/);
  });

  it('keeps the previous version retrievable when re-embedding an edit fails', async () => {
    await syncKnowledgeEntry(kbEntry());

    embeddingsDown();
    await expect(
      syncKnowledgeEntry(kbEntry({ answer: 'A retirement answer that never got embedded.' })),
    ).rejects.toThrow();

    // Old chunks and metadata are untouched: no hole, no lie in the status.
    embeddingsWork();
    const [hit] = await retrieveContext('retirement');
    expect(hit.text).toContain('27.5%');
    const status = await getIndexStatus();
    expect(status.kbEntries).toHaveLength(1);
    expect(status.totalChunks).toBe(1);
  });

  it('shrinking a source deletes only the surplus chunk slots', async () => {
    const long = kbEntry({
      type: 'article',
      question: undefined,
      answer: undefined,
      content: ('Retirement planning paragraph. '.repeat(70) + '\n\n').repeat(3),
    });
    await syncKnowledgeEntry(long);
    const before = (await getIndexStatus()).kbEntries[0].chunkCount;
    expect(before).toBeGreaterThan(1);

    await syncKnowledgeEntry(kbEntry());
    expect(kvStore.has('vasco:emb:kb:kb_1:0')).toBe(true);
    for (let i = 1; i < before; i++) {
      expect(kvStore.has(`vasco:emb:kb:kb_1:${i}`)).toBe(false);
      expect(kvStore.has(`vasco:chunk:kb:kb_1:${i}`)).toBe(false);
    }
    expect((await getIndexStatus()).totalChunks).toBe(1);
  });

  it('two syncs that overlap both land — neither overwrites the other', async () => {
    await Promise.all([
      syncKnowledgeEntry(kbEntry()),
      syncKnowledgeEntry(
        kbEntry({
          id: 'kb_2',
          title: 'Medical aid credits',
          question: 'medical?',
          answer: 'medical',
        }),
      ),
      syncArticle(article()),
    ]);

    const status = await getIndexStatus();
    expect(status.kbEntries.map((k) => k.entryId).sort()).toEqual(['kb_1', 'kb_2']);
    expect(status.articles.map((a) => a.articleId)).toEqual(['art-tfsa']);
    expect(await retrieveContext('medical')).toHaveLength(1);
    expect(await retrieveContext('retirement')).toHaveLength(1);
    expect(await retrieveContext('tfsa')).toHaveLength(1);
  });
});

// ============================================================================

describe('articles follow publication state', () => {
  it('a published article is indexed and cited by slug', async () => {
    const result = await syncArticle(article());
    expect(result.indexed).toBe(true);

    const [hit] = await retrieveContext('tfsa');
    expect(hit).toMatchObject({ sourceType: 'article', articleSlug: 'understanding-tfsa' });
  });

  it('an unpublished article is removed', async () => {
    await syncArticle(article());
    await syncArticle(article({ status: 'draft' }));
    expect(await retrieveContext('tfsa')).toEqual([]);
    expect((await getIndexStatus()).articles).toEqual([]);
  });

  it('a body that is too short is not indexed', async () => {
    const result = await syncArticle(article({ body: '<p>short</p>' }));
    expect(result).toEqual({ indexed: false, chunkCount: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('removeArticleFromIndex is a no-op for an article that was never indexed', async () => {
    await expect(removeArticleFromIndex('nope')).resolves.toBeUndefined();
  });
});

// ============================================================================

describe('full rebuild', () => {
  it('indexes every published article AND every live KB entry, skipping drafts of both', async () => {
    kvStore.set('article:art-tfsa', article());
    kvStore.set('article:art-draft', article({ id: 'art-draft', status: 'draft' }));
    seedKbEntries([
      kbEntry(),
      kbEntry({ id: 'kb_draft', status: 'draft', question: 'medical aid?', answer: 'medical' }),
    ]);

    const result = await indexAllArticles();
    expect(result).toMatchObject({ articlesIndexed: 1, kbEntriesIndexed: 1, errors: [] });
    expect(result.totalChunks).toBe(2);

    expect((await retrieveContext('tfsa'))[0].sourceType).toBe('article');
    expect((await retrieveContext('retirement'))[0].sourceType).toBe('kb');
    expect(await retrieveContext('medical')).toEqual([]);
  });

  it('a rebuild clears stale chunks written by an earlier incremental sync', async () => {
    await syncKnowledgeEntry(kbEntry());
    // The entry has since been archived directly in KV (no sync ran).
    seedKbEntries([kbEntry({ status: 'archived' })]);

    await indexAllArticles();
    expect(kvStore.has('vasco:emb:kb:kb_1:0')).toBe(false);
    expect(await retrieveContext('retirement')).toEqual([]);
  });

  it('one bad source does not abort the rebuild', async () => {
    kvStore.set('article:ok', article({ id: 'ok', slug: 'ok' }));
    seedKbEntries([kbEntry()]);
    let calls = 0;
    fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
      calls++;
      if (calls === 1) return { ok: false, status: 500, text: async () => 'boom' };
      const { input } = JSON.parse(init.body) as { input: string[] };
      return {
        ok: true,
        json: async () => ({ data: input.map((t, index) => ({ index, embedding: embed(t) })) }),
      };
    });

    const result = await indexAllArticles();
    expect(result.articlesIndexed).toBe(0);
    expect(result.kbEntriesIndexed).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('Understanding TFSA limits');
  });

  it('clearArticleIndex removes everything', async () => {
    kvStore.set('article:art-tfsa', article());
    seedKbEntries([kbEntry()]);
    await indexAllArticles();
    await clearArticleIndex();

    expect([...kvStore.keys()].filter((k) => k.startsWith('vasco:'))).toEqual([]);
    expect(await retrieveContext('tfsa')).toEqual([]);
  });
});

// ============================================================================

describe('index status for the admin UI', () => {
  it('reports nothing indexed when no index exists', async () => {
    const status = await getIndexStatus();
    expect(status).toMatchObject({
      indexed: false,
      articles: [],
      kbEntries: [],
      totalChunks: 0,
      lastFullIndex: null,
      lastUpdated: null,
      pendingArticles: 0,
      pendingKbEntries: 0,
      staleSources: 0,
    });
  });

  it('counts published articles and live entries that are not in the index yet', async () => {
    kvStore.set('article:art-tfsa', article());
    kvStore.set('article:art-2', article({ id: 'art-2', slug: 'two' }));
    seedKbEntries([
      kbEntry(),
      kbEntry({ id: 'kb_2' }),
      kbEntry({ id: 'kb_draft', status: 'draft' }),
    ]);
    await syncKnowledgeEntry(kbEntry());

    const status = await getIndexStatus();
    expect(status).toMatchObject({
      indexed: true,
      publishedArticleCount: 2,
      activeKbCount: 2,
      pendingArticles: 2,
      pendingKbEntries: 1,
      staleSources: 0,
      lastFullIndex: null,
    });
    expect(status.lastUpdated).toBeTruthy();
  });

  it('counts indexed sources that are no longer published or live as stale', async () => {
    kvStore.set('article:art-tfsa', article());
    seedKbEntries([kbEntry()]);
    await indexAllArticles();

    kvStore.set('article:art-tfsa', article({ status: 'draft' }));
    seedKbEntries([kbEntry({ status: 'archived' })]);

    const status = await getIndexStatus();
    expect(status.staleSources).toBe(2);
    expect(status.publishedArticleCount).toBe(0);
    expect(status.activeKbCount).toBe(0);
    expect(status.lastFullIndex).toBeTruthy();
  });
});

describe('retrieval edge cases', () => {
  it('returns nothing (and never calls the embeddings API) when there is no index', async () => {
    expect(await retrieveContext('anything')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns nothing rather than throwing when the embeddings API is down', async () => {
    await syncKnowledgeEntry(kbEntry());
    embeddingsDown();
    expect(await retrieveContext('retirement')).toEqual([]);
  });
});

describe('index documents written before per-source rows', () => {
  function seedLegacyIndex() {
    kvStore.set('vasco:article_index', {
      articles: [
        {
          articleId: 'legacy-1',
          title: 'Legacy TFSA article',
          slug: 'legacy-tfsa',
          chunkCount: 1,
          indexedAt: '2026-01-01T00:00:00Z',
        },
      ],
      lastFullIndex: '2026-01-01T00:00:00Z',
      totalChunks: 1,
    });
    kvStore.set('vasco:emb:legacy-1:0', {
      articleId: 'legacy-1',
      chunkIndex: 0,
      embedding: embed('tfsa'),
    });
    kvStore.set('vasco:chunk:legacy-1:0', {
      articleId: 'legacy-1',
      articleTitle: 'Legacy TFSA article',
      articleSlug: 'legacy-tfsa',
      chunkIndex: 0,
      text: 'Legacy TFSA text',
    });
  }

  it('still retrieves and reports sources listed only in the old document', async () => {
    seedLegacyIndex();
    const [hit] = await retrieveContext('tfsa');
    expect(hit).toMatchObject({ sourceType: 'article', articleSlug: 'legacy-tfsa' });

    const status = await getIndexStatus();
    expect(status.indexed).toBe(true);
    expect(status.articles.map((a) => a.articleId)).toEqual(['legacy-1']);
    expect(status.lastFullIndex).toBe('2026-01-01T00:00:00Z');
  });

  it('removing a legacy source strips it from the old document too', async () => {
    seedLegacyIndex();
    await removeArticleFromIndex('legacy-1');

    expect(kvStore.has('vasco:emb:legacy-1:0')).toBe(false);
    expect((await getIndexStatus()).articles).toEqual([]);
    expect(await retrieveContext('tfsa')).toEqual([]);
  });

  it('a full rebuild drains the old lists and removes what is no longer published', async () => {
    seedLegacyIndex();
    kvStore.set('article:art-tfsa', article());

    await indexAllArticles();

    const doc = kvStore.get('vasco:article_index') as { articles?: unknown[] };
    expect(doc.articles).toBeUndefined();
    expect(kvStore.has('vasco:emb:legacy-1:0')).toBe(false);
    expect((await getIndexStatus()).articles.map((a) => a.articleId)).toEqual(['art-tfsa']);
  });
});

// ============================================================================
// 2026-12-02: the one-shot rebuild ran out of CPU (546 WORKER_RESOURCE_LIMIT)
// ============================================================================

const { rebuildIndexStep } = await import('../vasco-rag-service.ts');

function embeddingCalls(): number {
  return fetchMock.mock.calls.length;
}

describe('rebuild in bounded steps', () => {
  function seedArticles(n: number) {
    for (let i = 0; i < n; i++) {
      const id = `art-${String(i).padStart(2, '0')}`;
      kvStore.set(`article:${id}`, article({ id, slug: id, title: `TFSA guide ${i}` }));
    }
  }

  it('stops at its chunk budget, says how much is left, and finishes on later calls', async () => {
    seedArticles(5);

    const first = await rebuildIndexStep({ chunkBudget: 2 });
    expect(first).toMatchObject({ done: false, reembedded: 2, remaining: 3 });
    // Not finished, so it is not recorded as a full rebuild.
    expect((await getIndexStatus()).lastFullIndex).toBeNull();

    const second = await rebuildIndexStep({ chunkBudget: 2 });
    expect(second).toMatchObject({ done: false, reembedded: 2, unchanged: 2, remaining: 1 });

    const third = await rebuildIndexStep({ chunkBudget: 2 });
    expect(third).toMatchObject({ done: true, reembedded: 1, unchanged: 4, remaining: 0 });
    expect(third.articlesIndexed).toBe(5);
    expect((await getIndexStatus()).lastFullIndex).not.toBeNull();
  });

  it('always makes progress, even when one source is bigger than the whole budget', async () => {
    seedArticles(2);
    const r = await rebuildIndexStep({ chunkBudget: 0 });
    expect(r.reembedded).toBe(1);
    expect(r.remaining).toBe(1);
  });

  it('does not re-embed a source whose text has not changed', async () => {
    seedArticles(3);
    seedKbEntries([kbEntry()]);
    await rebuildIndexStep();
    const callsAfterFirst = embeddingCalls();

    const again = await rebuildIndexStep();
    expect(again).toMatchObject({ done: true, reembedded: 0, unchanged: 4 });
    expect(embeddingCalls()).toBe(callsAfterFirst);
  });

  it('re-embeds only the source that changed', async () => {
    seedArticles(3);
    await rebuildIndexStep();
    kvStore.set(
      'article:art-01',
      article({ id: 'art-01', slug: 'art-01', title: 'TFSA guide 1', excerpt: 'Edited' }),
    );
    const r = await rebuildIndexStep();
    expect(r).toMatchObject({ reembedded: 1, unchanged: 2 });
  });

  it('a scope or priority change reaches retrieval without an embedding call', async () => {
    await syncKnowledgeEntry(kbEntry());
    const calls = embeddingCalls();

    const scoped = kbEntry({ agentScope: ['advice-engine'], priority: 10 });
    await syncKnowledgeEntry(scoped);
    expect(embeddingCalls()).toBe(calls);
    expect(kvStore.get('vasco:src:kb:kb_1')).toMatchObject({
      agentScope: ['advice-engine'],
      priority: 10,
    });
    // retrieveContext embeds the query itself; the source was not re-embedded.
    expect(await retrieveContext('retirement', { agentId: 'vasco-public' })).toEqual([]);
    expect(await retrieveContext('retirement', { agentId: 'advice-engine' })).toHaveLength(1);
  });

  it('rows indexed before content hashes existed are re-embedded once, then left alone', async () => {
    kvStore.set('article:art-tfsa', article());
    await syncArticle(article());
    const row = kvStore.get('vasco:src:art-tfsa') as Record<string, unknown>;
    delete row.contentHash;
    kvStore.set('vasco:src:art-tfsa', row);

    expect(await rebuildIndexStep()).toMatchObject({ reembedded: 1 });
    expect(await rebuildIndexStep()).toMatchObject({ reembedded: 0, unchanged: 1 });
  });

  it('a source named in `skip` is neither retried nor removed', async () => {
    kvStore.set('article:ok', article({ id: 'ok', slug: 'ok' }));
    await syncArticle(article({ id: 'ok', slug: 'ok' }));
    kvStore.set('article:ok', article({ id: 'ok', slug: 'ok', excerpt: 'changed' }));
    const calls = embeddingCalls();

    const r = await rebuildIndexStep({ skip: ['ok'] });
    expect(r).toMatchObject({ done: true, reembedded: 0, removed: 0, articlesIndexed: 1 });
    expect(embeddingCalls()).toBe(calls);
    expect(kvStore.has('vasco:src:ok')).toBe(true);
  });

  it('reports failed sources by key so the next step can skip them', async () => {
    seedKbEntries([kbEntry()]);
    embeddingsDown();
    const r = await rebuildIndexStep();
    expect(r.failedKeys).toEqual(['kb:kb_1']);
    expect(r.errors[0]).toContain('Retirement annuity contribution rule');
    expect(r.done).toBe(true);
  });

  it('writes chunks in batches instead of one request per row', async () => {
    const { mset, set } = (await import('../kv_store.tsx')) as unknown as {
      mset: ReturnType<typeof vi.fn>;
      set: ReturnType<typeof vi.fn>;
    };
    mset.mockClear();
    set.mockClear();
    const longText = Array.from({ length: 80 }, (_, i) =>
      `Paragraph ${i} about retirement. `.repeat(12),
    ).join('\n\n');
    await syncKnowledgeEntry(
      kbEntry({ type: 'reference', question: undefined, answer: undefined, content: longText }),
    );
    const chunkCount = (kvStore.get('vasco:src:kb:kb_1') as { chunkCount: number }).chunkCount;
    expect(chunkCount).toBeGreaterThan(10);
    // Two batched writes (vectors + text), not two per chunk.
    expect(mset).toHaveBeenCalledTimes(2);
  });
});

describe('long sources: adviser references and linked pages', () => {
  const longText = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      `Section ${i}. Estate duty is levied at 20% up to R30 million. `.repeat(10),
    ).join('\n\n');

  it('keeps far more passages for a reference document than for an ordinary entry', async () => {
    await syncKnowledgeEntry(
      kbEntry({
        id: 'kb_ref',
        type: 'reference',
        question: undefined,
        answer: undefined,
        content: longText(150),
      }),
    );
    await syncKnowledgeEntry(
      kbEntry({
        id: 'kb_art',
        type: 'article',
        question: undefined,
        answer: undefined,
        content: longText(150),
      }),
    );
    const ref = kvStore.get('vasco:src:kb:kb_ref') as { chunkCount: number };
    const plain = kvStore.get('vasco:src:kb:kb_art') as { chunkCount: number };
    expect(ref.chunkCount).toBeGreaterThan(40);
    expect(plain.chunkCount).toBe(40);
  });

  it('retrieves from every passage of a long source, past the first batch of keys', async () => {
    const text =
      longText(300) + '\n\nFinal section. The medical scheme fees tax credit applies here.';
    await syncKnowledgeEntry(
      kbEntry({
        id: 'kb_ref',
        type: 'reference',
        question: undefined,
        answer: undefined,
        content: text,
      }),
    );
    const { chunkCount } = kvStore.get('vasco:src:kb:kb_ref') as { chunkCount: number };
    expect(chunkCount).toBeGreaterThan(100);
    const hits = await retrieveContext('medical scheme');
    expect(hits[0]?.text).toContain('medical scheme fees tax credit');
  });

  it('a linked page carries its address into what retrieval returns', async () => {
    await syncKnowledgeEntry(
      kbEntry({
        id: 'kb_link',
        type: 'link',
        title: 'SARS rates of tax',
        question: undefined,
        answer: undefined,
        content: 'Retirement fund lump sum tax table. '.repeat(10),
        sourceUrl: 'https://www.sars.gov.za/tax-rates/',
      }),
    );
    const [hit] = await retrieveContext('retirement lump sum');
    expect(hit).toMatchObject({
      sourceType: 'kb',
      sourceUrl: 'https://www.sars.gov.za/tax-rates/',
    });
    expect(hit.text).toContain('Source: https://www.sars.gov.za/tax-rates/');
  });
});

describe('review follow-ups (PR #589)', () => {
  it('a step stops after its time budget even when every attempt fails', async () => {
    for (const id of ['a1', 'a2', 'a3']) {
      kvStore.set(`article:${id}`, article({ id, slug: id }));
    }
    embeddingsDown();
    const r = await rebuildIndexStep({ timeBudgetMs: -1 });
    // One attempt, then the (already spent) time budget stops the step.
    expect(r.failedKeys).toHaveLength(1);
    expect(r.remaining).toBe(2);
    expect(r.done).toBe(false);

    const next = await rebuildIndexStep({ timeBudgetMs: -1, skip: r.failedKeys });
    expect(next.failedKeys).toHaveLength(1);
    expect(next.failedKeys).not.toEqual(r.failedKeys);
  });

  it('the largest entry the server accepts is indexed completely, even split at paragraphs', async () => {
    // ~998-character paragraphs make the chunker advance ~800 characters a chunk.
    const para = 'Estate duty applies to the dutiable amount. '.repeat(22).slice(0, 998);
    const paras = Array.from({ length: 601 }, () => para);
    paras[paras.length - 1] = 'Final section: the medical scheme fees tax credit is reviewed here.';
    const text = paras.join('\n\n');
    expect(text.length).toBeLessThan(650_000);
    await syncKnowledgeEntry(
      kbEntry({
        id: 'kb_big',
        type: 'reference',
        question: undefined,
        answer: undefined,
        content: text,
      }),
    );
    const [hit] = await retrieveContext('medical scheme');
    expect(hit?.text).toContain('Final section');
  });

  it('refuses, rather than silently truncates, a long source that cannot fit', async () => {
    const text = Array.from({ length: 1100 }, (_, i) => `Section ${i}. ` + 'x'.repeat(900)).join(
      '\n\n',
    );
    await expect(
      syncKnowledgeEntry(
        kbEntry({
          id: 'kb_huge',
          type: 'reference',
          question: undefined,
          answer: undefined,
          content: text,
        }),
      ),
    ).rejects.toThrow('too long to index completely');
    expect(kvStore.has('vasco:src:kb:kb_huge')).toBe(false);
  });
});
