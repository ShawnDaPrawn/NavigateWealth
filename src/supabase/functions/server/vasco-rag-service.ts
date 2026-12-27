/**
 * Vasco RAG Service — Retrieval-Augmented Generation
 *
 * One knowledge index, two kinds of source:
 *
 *   article  — published Publications articles (`article:*`)
 *   kb       — "live" Knowledge Base entries written by admins in
 *              AI Management → Knowledge (`ai:kb:*`)
 *
 * Both are chunked, embedded with OpenAI `text-embedding-3-small` (256 dims)
 * and stored in KV. At query time the small vectors are scored, and the text is
 * fetched only for the winning chunks.
 *
 * Why KB entries live in the SAME index: until 2026-09 the Knowledge Base was
 * written to KV and read by nothing. Admins "seeded" entries and Vasco never
 * saw them. Every agent that retrieves context now goes through this index, so
 * a live KB entry is a retrievable source the moment it is saved.
 *
 * KV Key Conventions:
 *   vasco:src:{articleId}                    — article metadata (one row per source)
 *   vasco:src:kb:{entryId}                   — KB entry metadata (one row per source)
 *   vasco:emb:{articleId}:{chunkIndex}       — article embedding vector only
 *   vasco:chunk:{articleId}:{chunkIndex}     — article chunk text + metadata
 *   vasco:emb:kb:{entryId}:{chunkIndex}      — KB entry embedding vector only
 *   vasco:chunk:kb:{entryId}:{chunkIndex}    — KB entry chunk text + metadata
 *   vasco:article_index                      — timestamps only (+ legacy source lists)
 *
 * Why one metadata row PER SOURCE rather than one list in `vasco:article_index`:
 * the KV store has no compare-and-swap, so two syncs that overlap (two admins
 * saving, or the scheduled-publish cron overlapping an edit) would each
 * read the same list and the last writer would silently drop the other's
 * source. With a row per source, concurrent syncs touch different keys and
 * cannot lose each other's work. `vasco:article_index` documents written
 * before this scheme still carry `articles` / `kbEntries` arrays; they are
 * read as a fallback until the next full rebuild drains them.
 *
 * Replacing a source is non-destructive: the new chunks are generated and
 * written BEFORE anything old is removed, so an embedding outage during an
 * edit leaves the previous version retrievable rather than leaving a hole.
 *
 * Unchanged sources are not re-embedded. Every source row carries a hash of
 * the text it was embedded from; a sync or rebuild that finds the same hash
 * only refreshes the row's metadata (scope, priority, category).
 *
 * Why the rebuild is a series of steps: on 2026-12-02 every "Rebuild index"
 * press died with 546 WORKER_RESOURCE_LIMIT ("CPU Time exceeded") after about
 * a minute. One request re-embedded all 215 sources and wrote 2,066 KV rows
 * one at a time; an Edge Function request has about two seconds of CPU. A
 * step now does a bounded amount of embedding (writes batched), reports what
 * is left, and the admin UI calls again until nothing is.
 *
 * Memory Optimisation:
 *   - 256-dim embeddings (not 1536) → ~1 KB per vector instead of ~6 KB
 *   - Embeddings and text split across two KV entries → retrieval loads only vectors
 *   - Vectors read a few batches at a time during retrieval to avoid bulk loading
 */

import { createKvRepository } from './repositories/kv-repository.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { getAllEntries, type KBEntry } from './kb-service.ts';
import { getErrMsg } from './shared-logger-utils.ts';

const log = createModuleLogger('vasco-rag');

// ============================================================================
// TYPES
// ============================================================================

export type RagSourceType = 'article' | 'kb';

/**
 * Stored in vasco:emb:* — lightweight, loaded in bulk during search.
 * `articleId` is kept as the field name for backward compatibility with data
 * indexed before KB entries joined the index; for a KB source it holds the
 * entry id.
 */
interface StoredEmbedding {
  sourceType?: RagSourceType;
  articleId: string;
  chunkIndex: number;
  embedding: number[];
}

/** Stored in vasco:chunk:* — only fetched for top-K results */
interface StoredChunk {
  sourceType?: RagSourceType;
  articleId: string;
  articleTitle: string;
  /** Empty for KB entries — they have no public page to link to. */
  articleSlug: string;
  chunkIndex: number;
  text: string;
  /** Linked web pages only. */
  sourceUrl?: string;
}

/** Stored in vasco:src:* — one row per indexed source. */
interface IndexedSource {
  sourceType: RagSourceType;
  sourceId: string;
  title: string;
  /** Empty for KB entries. */
  slug: string;
  chunkCount: number;
  indexedAt: string;
  /** Hash of the text the chunks were embedded from. Absent on rows written before 2026-12. */
  contentHash?: string;
  // KB entries only
  type?: KBEntry['type'];
  category?: string;
  agentScope?: 'all' | string[];
  priority?: number;
  /** Linked web pages only: where the text came from. */
  sourceUrl?: string;
}

export interface IndexedArticleMeta {
  articleId: string;
  title: string;
  slug: string;
  chunkCount: number;
  indexedAt: string;
}

export interface IndexedKnowledgeMeta {
  entryId: string;
  title: string;
  type: KBEntry['type'];
  category: string;
  chunkCount: number;
  indexedAt: string;
  agentScope: 'all' | string[];
  priority: number;
}

/**
 * `vasco:article_index`. Today it holds timestamps. Documents written before
 * per-source rows also carry the source lists; those are honoured until the
 * next full rebuild drains them.
 */
export interface ArticleIndex {
  lastFullIndex: string | null;
  lastUpdated?: string;
  /** @deprecated legacy — sources now live in vasco:src:* */
  articles?: IndexedArticleMeta[];
  /** @deprecated legacy — sources now live in vasco:src:* */
  kbEntries?: IndexedKnowledgeMeta[];
  /** @deprecated legacy — derived from the source rows now */
  totalChunks?: number;
}

export interface RetrievedContext {
  text: string;
  articleTitle: string;
  articleSlug: string;
  score: number;
  sourceType: RagSourceType;
  sourceId: string;
  /** Set for a KB entry that links to a page on another site. */
  sourceUrl?: string;
}

export interface IndexResult {
  articlesIndexed: number;
  kbEntriesIndexed: number;
  totalChunks: number;
  errors: string[];
  durationMs: number;
}

export interface RebuildStepOptions {
  /**
   * Source keys that already failed earlier in this rebuild. They are left as
   * they are (not retried, not removed) so a source that keeps failing cannot
   * keep the rebuild going forever.
   */
  skip?: string[];
  /** Stop starting new sources once this many chunks were embedded in this call. */
  chunkBudget?: number;
  /** Stop starting new sources after this much wall time (ms). */
  timeBudgetMs?: number;
}

/** One step of a rebuild. `done: false` means call again. */
export interface RebuildStepResult extends IndexResult {
  done: boolean;
  /** Sources still waiting to be (re-)embedded after this step. */
  remaining: number;
  /** Sources (re-)embedded in this step. */
  reembedded: number;
  /** Sources found already up to date in this step. */
  unchanged: number;
  /** Stale sources removed in this step. */
  removed: number;
  /** Keys of the sources that failed in this step; send them back as `skip`. */
  failedKeys: string[];
}

export interface SourceSyncResult {
  indexed: boolean;
  chunkCount: number;
}

/** What the admin UI shows on the Knowledge tab. */
export interface KnowledgeIndexStatus {
  indexed: boolean;
  articles: IndexedArticleMeta[];
  kbEntries: IndexedKnowledgeMeta[];
  totalChunks: number;
  lastFullIndex: string | null;
  lastUpdated: string | null;
  /** Published articles in Publications right now. */
  publishedArticleCount: number;
  /** KB entries whose status is `active` right now. */
  activeKbCount: number;
  /** Published articles that are NOT in the index yet. */
  pendingArticles: number;
  /** Active KB entries that are NOT in the index yet. */
  pendingKbEntries: number;
  /** Indexed sources that are no longer published / active — should be removed. */
  staleSources: number;
}

interface ArticleRecord {
  id: string;
  title: string;
  slug: string;
  status: string;
  body?: string;
  content?: string;
  excerpt?: string;
}

// ============================================================================
// CONSTANTS
// ============================================================================

const EMBEDDING_MODEL = 'text-embedding-3-small';
/**
 * Use 256 dimensions instead of the default 1536.
 * This reduces per-vector memory from ~12 KB to ~2 KB with minimal
 * quality loss for short-document retrieval tasks.
 */
const EMBEDDING_DIMENSIONS = 256;

/** Target chunk size in characters (~500 tokens ≈ ~2000 chars) */
const CHUNK_SIZE = 1800;
/** Overlap between chunks for context continuity */
const CHUNK_OVERLAP = 200;
/** Maximum chunks to store for an article or an ordinary KB entry. */
const MAX_CHUNKS_PER_ARTICLE = 10;
const MAX_CHUNKS_PER_KB_ENTRY = 40;
/**
 * Adviser reference documents (handbooks) and linked web pages are long by
 * nature; one entry may hold 650,000 characters and the admin UI splits a
 * longer upload into parts. Chunking can advance as little as
 * CHUNK_SIZE / 2 − CHUNK_OVERLAP (700 characters) per chunk when it breaks at
 * paragraphs, so the largest accepted entry needs up to ~930 chunks. 1,000
 * covers it, and a long source that would still be cut short is refused
 * rather than silently truncated (see upsertSource).
 */
const MAX_CHUNKS_PER_LONG_SOURCE = 1000;
/** Embeddings requested per OpenAI call. */
const EMBEDDING_BATCH = 96;
/** KV rows written / read / deleted per request. `mget`/`mdel` put keys in the URL. */
const KV_BATCH = 100;
/** Batches of vectors a search reads at once: about 2.5 MB held at a time. */
const SEARCH_READS = 5;
/** Default budget for one rebuild step — far inside one request's CPU allowance. */
const DEFAULT_STEP_CHUNK_BUDGET = 150;
const DEFAULT_STEP_TIME_BUDGET_MS = 25_000;
/** Bump when chunking changes, so every source is re-embedded once. */
const CHUNKING_VERSION = 'c1';
/** Top-K chunks to retrieve at query time */
const TOP_K = 4;
/** Minimum similarity score to include in context */
const MIN_SIMILARITY = 0.3;
/** Articles shorter than this are skipped — there is nothing to retrieve. */
const MIN_ARTICLE_BODY_CHARS = 100;
/**
 * KB priority (1–10) nudges the similarity score: priority 10 → +15%,
 * priority 1 → −12%. Enough to break ties in favour of what the admin marked
 * as essential, not enough to surface an irrelevant entry.
 */
const PRIORITY_BOOST_PER_POINT = 0.03;
const DEFAULT_PRIORITY = 5;

const INDEX_ID = 'article_index'; // key: vasco:article_index
const KB_SOURCE_PREFIX = 'kb:';

// Typed repositories over the namespaces this service owns/reads.
const indexRepo = createKvRepository<ArticleIndex>('vasco:');
const srcRepo = createKvRepository<IndexedSource>('vasco:src:');
const embRepo = createKvRepository<StoredEmbedding>('vasco:emb:');
const chunkRepo = createKvRepository<StoredChunk>('vasco:chunk:');
const articleRepo = createKvRepository<ArticleRecord>('article:');

/** The id segment used in vasco:src:/vasco:emb:/vasco:chunk: keys for a source. */
function sourceKey(sourceType: RagSourceType, sourceId: string): string {
  return sourceType === 'kb' ? `${KB_SOURCE_PREFIX}${sourceId}` : sourceId;
}

// ============================================================================
// HTML STRIPPING & TEXT CLEANING
// ============================================================================

function stripHtml(html: string): string {
  return html
    .replace(/<\/?(p|div|br|h[1-6]|li|tr|blockquote)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#\d+;/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ============================================================================
// CHUNKING
// ============================================================================

function chunkText(text: string, maxChunks = MAX_CHUNKS_PER_ARTICLE): string[] {
  if (text.length <= CHUNK_SIZE) {
    return [text.trim()].filter(Boolean);
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + CHUNK_SIZE, text.length);

    if (end < text.length) {
      const paragraphBreak = text.lastIndexOf('\n\n', end);
      if (paragraphBreak > start + CHUNK_SIZE * 0.5) {
        end = paragraphBreak;
      } else {
        const sentenceBreak = text.lastIndexOf('. ', end);
        if (sentenceBreak > start + CHUNK_SIZE * 0.5) {
          end = sentenceBreak + 1;
        }
      }
    }

    const chunk = text.slice(start, end).trim();
    if (chunk.length > 50) {
      chunks.push(chunk);
    }

    const nextStart = end - CHUNK_OVERLAP;
    // Prevent infinite loop: always advance past current start
    start = nextStart > start ? nextStart : end;
  }

  return chunks.slice(0, maxChunks);
}

/** How many chunks a KB entry of this type may keep. */
function maxChunksForEntry(type: KBEntry['type'] | undefined): number {
  return type === 'reference' || type === 'link'
    ? MAX_CHUNKS_PER_LONG_SOURCE
    : MAX_CHUNKS_PER_KB_ENTRY;
}

/** Cheap upper bound on the chunks a text will produce, for step budgeting. */
function estimateChunks(text: string, maxChunks: number): number {
  return Math.min(maxChunks, Math.max(1, Math.ceil(text.length / (CHUNK_SIZE - CHUNK_OVERLAP))));
}

async function hashText(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function inBatches<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The text Vasco should be able to retrieve for an article. */
function articleToText(article: ArticleRecord): string | null {
  const body = article.body || article.content || '';
  if (!body || body.length < MIN_ARTICLE_BODY_CHARS) return null;
  const plainText = stripHtml(body);
  return `${article.title}\n\n${article.excerpt || ''}\n\n${plainText}`;
}

/**
 * The text Vasco should be able to retrieve for a KB entry. Q&A entries put
 * the question first so a matching visitor question scores highly against it.
 */
export function knowledgeEntryToText(entry: KBEntry): string {
  const parts: string[] = [entry.title];
  if (entry.type === 'link' && entry.sourceUrl) parts.push(`Source: ${entry.sourceUrl}`);
  if (entry.question || entry.answer) {
    parts.push(
      [
        entry.question ? `Question: ${entry.question}` : '',
        entry.answer ? `Answer: ${entry.answer}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }
  if (entry.content) parts.push(stripHtml(entry.content));
  return parts.filter(Boolean).join('\n\n').trim();
}

// ============================================================================
// EMBEDDING GENERATION (256-dim)
// ============================================================================

/** Embed any number of texts, EMBEDDING_BATCH per API call, in order. */
async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  if (texts.length <= EMBEDDING_BATCH) return await embedBatch(texts);
  const out: number[][] = [];
  for (const batch of inBatches(texts, EMBEDDING_BATCH)) out.push(...(await embedBatch(batch)));
  return out;
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  const openaiKey = Deno.env.get('OPENAI_API_KEY');
  if (!openaiKey) throw new Error('OPENAI_API_KEY not configured');

  const response = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${openaiKey}`,
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      input: texts,
      dimensions: EMBEDDING_DIMENSIONS,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    log.error('OpenAI embedding API error', { status: response.status, body: errorText });
    throw new Error(`Embedding generation failed: ${response.status}`);
  }

  const data = await response.json();
  const sorted = data.data.sort((a: { index: number }, b: { index: number }) => a.index - b.index);
  return sorted.map((item: { embedding: number[] }) => item.embedding);
}

// ============================================================================
// COSINE SIMILARITY
// ============================================================================

function cosineSimilarity(a: number[], b: number[]): number {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dotProduct / denominator;
}

// ============================================================================
// SOURCE LISTING — per-source rows, with the legacy list as fallback
// ============================================================================

function legacyArticleToSource(meta: IndexedArticleMeta): IndexedSource {
  return {
    sourceType: 'article',
    sourceId: meta.articleId,
    title: meta.title,
    slug: meta.slug,
    chunkCount: meta.chunkCount,
    indexedAt: meta.indexedAt,
  };
}

function legacyKnowledgeToSource(meta: IndexedKnowledgeMeta): IndexedSource {
  return {
    sourceType: 'kb',
    sourceId: meta.entryId,
    title: meta.title,
    slug: '',
    chunkCount: meta.chunkCount,
    indexedAt: meta.indexedAt,
    type: meta.type,
    category: meta.category,
    agentScope: meta.agentScope,
    priority: meta.priority,
  };
}

/**
 * Every indexed source. Per-source rows win; a pre-migration index document's
 * embedded lists fill in anything not yet written as a row.
 */
async function loadSources(
  reason: string,
): Promise<{ sources: IndexedSource[]; index: ArticleIndex | null }> {
  const [rows, index] = await Promise.all([srcRepo.listAll(reason), indexRepo.get(INDEX_ID)]);

  const byKey = new Map<string, IndexedSource>();
  for (const row of rows) {
    if (row?.sourceType && row.sourceId) byKey.set(sourceKey(row.sourceType, row.sourceId), row);
  }
  for (const meta of index?.articles ?? []) {
    const key = sourceKey('article', meta.articleId);
    if (!byKey.has(key)) byKey.set(key, legacyArticleToSource(meta));
  }
  for (const meta of index?.kbEntries ?? []) {
    const key = sourceKey('kb', meta.entryId);
    if (!byKey.has(key)) byKey.set(key, legacyKnowledgeToSource(meta));
  }

  return { sources: Array.from(byKey.values()), index };
}

async function findSource(
  sourceType: RagSourceType,
  sourceId: string,
): Promise<IndexedSource | null> {
  const row = await srcRepo.get(sourceKey(sourceType, sourceId));
  if (row) return row;

  // Legacy fallback: a source indexed before per-source rows existed.
  const index = await indexRepo.get(INDEX_ID);
  if (sourceType === 'article') {
    const meta = index?.articles?.find((a) => a.articleId === sourceId);
    return meta ? legacyArticleToSource(meta) : null;
  }
  const meta = index?.kbEntries?.find((k) => k.entryId === sourceId);
  return meta ? legacyKnowledgeToSource(meta) : null;
}

/**
 * Update the index document's timestamps. Timestamps are the only shared
 * state left in it, and last-writer-wins on a timestamp loses nothing.
 * A full rebuild also drains the legacy source lists.
 */
async function touchIndex(fullRebuildAt?: string): Promise<void> {
  const existing = await indexRepo.get(INDEX_ID);
  const now = new Date().toISOString();
  if (fullRebuildAt) {
    await indexRepo.put(INDEX_ID, { lastFullIndex: fullRebuildAt, lastUpdated: now });
    return;
  }
  await indexRepo.put(INDEX_ID, {
    ...(existing ?? {}),
    lastFullIndex: existing?.lastFullIndex ?? null,
    lastUpdated: now,
  });
}

/** Strip a legacy list entry once its per-source row (or removal) supersedes it. */
async function dropLegacyEntry(sourceType: RagSourceType, sourceId: string): Promise<void> {
  const index = await indexRepo.get(INDEX_ID);
  if (!index) return;
  const hasLegacy =
    sourceType === 'article'
      ? index.articles?.some((a) => a.articleId === sourceId)
      : index.kbEntries?.some((k) => k.entryId === sourceId);
  if (!hasLegacy) return;

  await indexRepo.put(INDEX_ID, {
    ...index,
    articles:
      sourceType === 'article'
        ? index.articles?.filter((a) => a.articleId !== sourceId)
        : index.articles,
    kbEntries:
      sourceType === 'kb'
        ? index.kbEntries?.filter((k) => k.entryId !== sourceId)
        : index.kbEntries,
  });
}

// ============================================================================
// SOURCE STORAGE
// ============================================================================

/**
 * Delete chunk entries `from` .. `to - 1` for a source.
 */
async function deleteChunkRange(
  sourceType: RagSourceType,
  sourceId: string,
  from: number,
  to: number,
): Promise<void> {
  if (to <= from) return;
  const base = sourceKey(sourceType, sourceId);
  const ids = Array.from({ length: to - from }, (_, i) => `${base}:${from + i}`);
  for (const batch of inBatches(ids, KV_BATCH)) {
    await Promise.all([embRepo.removeMany(batch), chunkRepo.removeMany(batch)]);
  }
}

/**
 * Remove one source completely: its chunks, its row, and any legacy list entry.
 */
async function removeSource(source: IndexedSource): Promise<void> {
  await deleteChunkRange(source.sourceType, source.sourceId, 0, source.chunkCount);
  await srcRepo.remove(sourceKey(source.sourceType, source.sourceId));
  await dropLegacyEntry(source.sourceType, source.sourceId);
}

/**
 * Chunk, embed and store one source, replacing whatever was there before
 * WITHOUT a window in which nothing is retrievable:
 *
 *   1. embed (the call most likely to fail — nothing has changed yet if it does)
 *   2. write the new chunks over slots 0..n-1 (batched)
 *   3. delete old slots beyond n, if the source shrank
 *   4. write the source row
 *
 * A source whose text hashes the same as what is indexed is not re-embedded;
 * its row is rewritten only if its metadata (scope, priority…) changed.
 *
 * Returns the number of chunks indexed (0 means there was nothing worth
 * indexing and the source was removed instead) and whether embedding ran.
 */
async function upsertSource(
  meta: Omit<IndexedSource, 'chunkCount' | 'indexedAt' | 'contentHash'>,
  text: string,
  maxChunks: number,
): Promise<{ chunkCount: number; embedded: boolean }> {
  const previous = await findSource(meta.sourceType, meta.sourceId);
  const contentHash = await sourceHash(meta, text, maxChunks);
  const base = sourceKey(meta.sourceType, meta.sourceId);

  if (previous && previous.contentHash === contentHash && previous.chunkCount > 0) {
    if (metaChanged(previous, meta)) {
      await srcRepo.put(base, { ...previous, ...meta, contentHash });
    }
    return { chunkCount: previous.chunkCount, embedded: false };
  }

  const all = chunkText(text, Number.POSITIVE_INFINITY);
  if (all.length > maxChunks && maxChunks === MAX_CHUNKS_PER_LONG_SOURCE) {
    // A handbook part or a linked page indexed without its last sections
    // would look complete and then be hash-skipped forever.
    throw new Error(
      `"${meta.title}" is too long to index completely (${all.length} passages, the most is ${maxChunks}). Split it into smaller parts.`,
    );
  }
  const chunks = all.slice(0, maxChunks);

  if (chunks.length === 0) {
    if (previous) await removeSource(previous);
    return { chunkCount: 0, embedded: false };
  }

  // Throws → nothing below has run.
  const embeddings = await generateEmbeddings(chunks);

  const rows = chunks.map((chunk, i) => ({
    id: `${base}:${i}`,
    emb: {
      sourceType: meta.sourceType,
      articleId: meta.sourceId,
      chunkIndex: i,
      embedding: embeddings[i],
    } satisfies StoredEmbedding,
    chunk: {
      sourceType: meta.sourceType,
      articleId: meta.sourceId,
      articleTitle: meta.title,
      articleSlug: meta.slug,
      chunkIndex: i,
      text: chunk,
      ...(meta.sourceUrl ? { sourceUrl: meta.sourceUrl } : {}),
    } satisfies StoredChunk,
  }));
  // One request per batch rather than two per chunk: the per-request CPU is
  // what killed the old one-shot rebuild.
  for (const batch of inBatches(rows, KV_BATCH)) {
    await Promise.all([
      embRepo.putMany(batch.map((r) => [r.id, r.emb] as const)),
      chunkRepo.putMany(batch.map((r) => [r.id, r.chunk] as const)),
    ]);
  }

  // Release reference to embeddings array before the caller moves on
  embeddings.length = 0;

  if (previous && previous.chunkCount > chunks.length) {
    await deleteChunkRange(meta.sourceType, meta.sourceId, chunks.length, previous.chunkCount);
  }

  await srcRepo.put(base, {
    ...meta,
    chunkCount: chunks.length,
    indexedAt: new Date().toISOString(),
    contentHash,
  });
  await dropLegacyEntry(meta.sourceType, meta.sourceId);

  return { chunkCount: chunks.length, embedded: true };
}

/** Everything that changes the stored chunks, so the same hash means the same chunks. */
async function sourceHash(
  meta: Omit<IndexedSource, 'chunkCount' | 'indexedAt' | 'contentHash'>,
  text: string,
  maxChunks: number,
): Promise<string> {
  return await hashText(
    [CHUNKING_VERSION, maxChunks, meta.title, meta.slug, meta.sourceUrl ?? '', text].join('\u0000'),
  );
}

function metaChanged(
  previous: IndexedSource,
  meta: Omit<IndexedSource, 'chunkCount' | 'indexedAt' | 'contentHash'>,
): boolean {
  return (
    previous.type !== meta.type ||
    previous.category !== meta.category ||
    previous.priority !== meta.priority ||
    JSON.stringify(previous.agentScope ?? null) !== JSON.stringify(meta.agentScope ?? null)
  );
}

function knowledgeSourceMeta(
  entry: KBEntry,
): Omit<IndexedSource, 'chunkCount' | 'indexedAt' | 'contentHash'> {
  return {
    sourceType: 'kb',
    sourceId: entry.id,
    title: entry.title,
    slug: '',
    type: entry.type,
    category: entry.category,
    agentScope: entry.agentScope ?? 'all',
    priority: entry.priority ?? DEFAULT_PRIORITY,
    ...(entry.type === 'link' && entry.sourceUrl ? { sourceUrl: entry.sourceUrl } : {}),
  };
}

function articleSourceMeta(
  article: ArticleRecord,
): Omit<IndexedSource, 'chunkCount' | 'indexedAt' | 'contentHash'> {
  return {
    sourceType: 'article',
    sourceId: article.id,
    title: article.title,
    slug: article.slug,
  };
}

// ============================================================================
// FULL REBUILD — in bounded steps
// ============================================================================

interface WantedSource {
  key: string;
  label: string;
  meta: Omit<IndexedSource, 'chunkCount' | 'indexedAt' | 'contentHash'>;
  text: string;
  maxChunks: number;
}

/** Every source that should be in the index right now, in a stable order. */
async function listWantedSources(reason: string): Promise<WantedSource[]> {
  const [allArticles, allEntries] = await Promise.all([
    articleRepo.listAll(reason),
    getAllEntries(),
  ]);
  const wanted: WantedSource[] = [];

  const published = allArticles
    .filter((a) => a.status === 'published')
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const article of published) {
    const text = articleToText(article);
    if (!text) continue;
    wanted.push({
      key: sourceKey('article', article.id),
      label: `article "${article.title || article.id}"`,
      meta: articleSourceMeta(article),
      text,
      maxChunks: MAX_CHUNKS_PER_ARTICLE,
    });
  }

  const live = allEntries
    .filter((e) => e.status === 'active')
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const entry of live) {
    wanted.push({
      key: sourceKey('kb', entry.id),
      label: `knowledge entry "${entry.title || entry.id}"`,
      meta: knowledgeSourceMeta(entry),
      text: knowledgeEntryToText(entry),
      maxChunks: maxChunksForEntry(entry.type),
    });
  }
  return wanted;
}

/**
 * One bounded step of bringing the whole index in line with reality: every
 * published article and every live KB entry is indexed, and anything indexed
 * that is no longer published / live is removed.
 *
 * Sources whose text is unchanged since they were indexed cost a hash and
 * nothing else. The rest are embedded in order until the step's budget is
 * spent (at least one per step, so a step always makes progress); the caller
 * calls again while `done` is false. Each source is replaced
 * non-destructively, so stopping anywhere leaves the previous versions in
 * place rather than a half-empty index.
 */
export async function rebuildIndexStep(
  options: RebuildStepOptions = {},
): Promise<RebuildStepResult> {
  const startTime = Date.now();
  const chunkBudget = options.chunkBudget ?? DEFAULT_STEP_CHUNK_BUDGET;
  const timeBudgetMs = options.timeBudgetMs ?? DEFAULT_STEP_TIME_BUDGET_MS;
  const skip = new Set(options.skip ?? []);
  const errors: string[] = [];
  const failedKeys: string[] = [];

  const [wanted, { sources }] = await Promise.all([
    listWantedSources('vasco index rebuild'),
    loadSources('vasco index rebuild'),
  ]);
  const indexedByKey = new Map(sources.map((s) => [sourceKey(s.sourceType, s.sourceId), s]));

  let reembedded = 0;
  let unchanged = 0;
  let removed = 0;
  let remaining = 0;
  let embeddedChunks = 0;
  /** Sources this step tried to embed, successfully or not. */
  let attempted = 0;
  let stopped = false;
  const indexedNow = new Map<string, { sourceType: RagSourceType; chunkCount: number }>();

  for (const source of wanted) {
    const previous = indexedByKey.get(source.key);
    if (skip.has(source.key)) {
      if (previous) {
        indexedNow.set(source.key, {
          sourceType: previous.sourceType,
          chunkCount: previous.chunkCount,
        });
      }
      continue;
    }

    // Up to date already? A hash, no embedding.
    if (previous && previous.chunkCount > 0 && previous.contentHash) {
      const hash = await sourceHash(source.meta, source.text, source.maxChunks);
      if (hash === previous.contentHash) {
        if (metaChanged(previous, source.meta)) {
          await srcRepo.put(source.key, { ...previous, ...source.meta, contentHash: hash });
        }
        unchanged++;
        indexedNow.set(source.key, {
          sourceType: previous.sourceType,
          chunkCount: previous.chunkCount,
        });
        continue;
      }
    }

    // After the first attempt — success or failure — respect both budgets. A
    // provider outage must not turn one step into an attempt at every source.
    if (!stopped && attempted > 0) {
      const estimate = estimateChunks(source.text, source.maxChunks);
      if (
        (embeddedChunks > 0 && embeddedChunks + estimate > chunkBudget) ||
        Date.now() - startTime > timeBudgetMs
      ) {
        stopped = true;
      }
    }
    if (stopped) {
      remaining++;
      if (previous) {
        indexedNow.set(source.key, {
          sourceType: previous.sourceType,
          chunkCount: previous.chunkCount,
        });
      }
      continue;
    }

    attempted++;
    try {
      const { chunkCount, embedded } = await upsertSource(
        source.meta,
        source.text,
        source.maxChunks,
      );
      if (embedded) {
        reembedded++;
        embeddedChunks += chunkCount;
        log.info(`Indexed ${source.label}: ${chunkCount} chunks`);
      } else {
        unchanged++;
      }
      if (chunkCount > 0) {
        indexedNow.set(source.key, { sourceType: source.meta.sourceType, chunkCount });
      }
    } catch (err) {
      const msg = `Failed to index ${source.label}: ${getErrMsg(err)}`;
      errors.push(msg);
      failedKeys.push(source.key);
      log.error(msg);
      // Keep whatever was indexed for it before.
      if (previous) {
        indexedNow.set(source.key, {
          sourceType: previous.sourceType,
          chunkCount: previous.chunkCount,
        });
      }
    }
  }

  // ── Remove what is no longer wanted ─────────────────────────────────────
  const wantedKeys = new Set(wanted.map((w) => w.key));
  for (const source of sources) {
    const key = sourceKey(source.sourceType, source.sourceId);
    if (!wantedKeys.has(key)) {
      await removeSource(source);
      removed++;
      log.info(`Removed stale ${source.sourceType} "${source.title}" from index`);
    }
  }

  const done = remaining === 0;
  await touchIndex(done ? new Date().toISOString() : undefined);

  let articlesIndexed = 0;
  let kbEntriesIndexed = 0;
  let totalChunks = 0;
  for (const s of indexedNow.values()) {
    if (s.sourceType === 'article') articlesIndexed++;
    else kbEntriesIndexed++;
    totalChunks += s.chunkCount;
  }

  const durationMs = Date.now() - startTime;
  log.info('Index rebuild step', {
    done,
    reembedded,
    unchanged,
    removed,
    remaining,
    failed: failedKeys.length,
    embeddedChunks,
    durationMs,
  });

  return {
    done,
    remaining,
    reembedded,
    unchanged,
    removed,
    failedKeys,
    articlesIndexed,
    kbEntriesIndexed,
    totalChunks,
    errors,
    durationMs,
  };
}

/**
 * The whole rebuild in one call, with no budget. For tests and scripts only:
 * in an Edge Function request use `rebuildIndexStep` — a large index does not
 * fit in one request's CPU allowance, which is exactly how this used to fail.
 */
export async function indexAllArticles(): Promise<IndexResult> {
  const r = await rebuildIndexStep({
    chunkBudget: Number.POSITIVE_INFINITY,
    timeBudgetMs: Number.POSITIVE_INFINITY,
  });
  return {
    articlesIndexed: r.articlesIndexed,
    kbEntriesIndexed: r.kbEntriesIndexed,
    totalChunks: r.totalChunks,
    errors: r.errors,
    durationMs: r.durationMs,
  };
}

export async function getArticleIndex(): Promise<ArticleIndex | null> {
  return await indexRepo.get(INDEX_ID);
}

/**
 * Everything the Knowledge tab needs to tell the admin whether what they see
 * in Publications / the Knowledge Base is what Vasco can actually retrieve.
 */
export async function getIndexStatus(): Promise<KnowledgeIndexStatus> {
  const [{ sources, index }, allArticles, allEntries] = await Promise.all([
    loadSources('vasco index status'),
    articleRepo.listAll('vasco index status'),
    getAllEntries(),
  ]);

  const publishedIds = new Set(
    allArticles.filter((a) => a.status === 'published' && articleToText(a)).map((a) => a.id),
  );
  const activeIds = new Set(allEntries.filter((e) => e.status === 'active').map((e) => e.id));

  const articles: IndexedArticleMeta[] = [];
  const kbEntries: IndexedKnowledgeMeta[] = [];
  let totalChunks = 0;
  let staleSources = 0;

  for (const s of sources) {
    totalChunks += s.chunkCount;
    if (s.sourceType === 'article') {
      articles.push({
        articleId: s.sourceId,
        title: s.title,
        slug: s.slug,
        chunkCount: s.chunkCount,
        indexedAt: s.indexedAt,
      });
      if (!publishedIds.has(s.sourceId)) staleSources++;
    } else {
      kbEntries.push({
        entryId: s.sourceId,
        title: s.title,
        type: s.type ?? 'article',
        category: s.category ?? '',
        chunkCount: s.chunkCount,
        indexedAt: s.indexedAt,
        agentScope: s.agentScope ?? 'all',
        priority: s.priority ?? DEFAULT_PRIORITY,
      });
      if (!activeIds.has(s.sourceId)) staleSources++;
    }
  }

  const indexedArticleIds = new Set(articles.map((a) => a.articleId));
  const indexedKbIds = new Set(kbEntries.map((k) => k.entryId));
  let pendingArticles = 0;
  for (const id of publishedIds) if (!indexedArticleIds.has(id)) pendingArticles++;
  let pendingKbEntries = 0;
  for (const id of activeIds) if (!indexedKbIds.has(id)) pendingKbEntries++;

  return {
    indexed: !!index || sources.length > 0,
    articles,
    kbEntries,
    totalChunks,
    lastFullIndex: index?.lastFullIndex ?? null,
    lastUpdated: index?.lastUpdated ?? index?.lastFullIndex ?? null,
    publishedArticleCount: publishedIds.size,
    activeKbCount: activeIds.size,
    pendingArticles,
    pendingKbEntries,
    staleSources,
  };
}

export async function clearArticleIndex(): Promise<void> {
  const { sources } = await loadSources('vasco index clear');
  for (const source of sources) {
    await deleteChunkRange(source.sourceType, source.sourceId, 0, source.chunkCount);
    await srcRepo.remove(sourceKey(source.sourceType, source.sourceId));
  }
  await indexRepo.remove(INDEX_ID);
  log.info('Knowledge index cleared');
}

// ============================================================================
// INCREMENTAL SYNC — one source at a time
// ============================================================================

/**
 * Bring the index in line with one KB entry: a live entry is (re-)embedded, a
 * draft/archived one is removed. Called on every KB write so an admin never
 * has to press "rebuild" for their own change to reach Vasco. Safe to run
 * concurrently with other syncs — each source owns its own keys.
 */
export async function syncKnowledgeEntry(entry: KBEntry): Promise<SourceSyncResult> {
  if (entry.status !== 'active') {
    await removeKnowledgeEntryFromIndex(entry.id);
    log.info('Knowledge entry removed from index', { id: entry.id, status: entry.status });
    return { indexed: false, chunkCount: 0 };
  }

  const { chunkCount, embedded } = await upsertSource(
    knowledgeSourceMeta(entry),
    knowledgeEntryToText(entry),
    maxChunksForEntry(entry.type),
  );
  if (embedded) await touchIndex();

  log.info('Knowledge entry synced to index', { id: entry.id, chunkCount, embedded });
  return { indexed: chunkCount > 0, chunkCount };
}

export async function removeKnowledgeEntryFromIndex(entryId: string): Promise<void> {
  const previous = await findSource('kb', entryId);
  if (!previous) return;

  await removeSource(previous);
  await touchIndex();
  log.info('Knowledge entry removed from index', { id: entryId });
}

/**
 * Bring the index in line with one article: published → (re-)embedded,
 * anything else (draft, scheduled, archived, deleted) → removed.
 */
export async function syncArticle(article: ArticleRecord): Promise<SourceSyncResult> {
  const text = article.status === 'published' ? articleToText(article) : null;
  if (!text) {
    await removeArticleFromIndex(article.id);
    return { indexed: false, chunkCount: 0 };
  }

  const { chunkCount, embedded } = await upsertSource(
    articleSourceMeta(article),
    text,
    MAX_CHUNKS_PER_ARTICLE,
  );
  if (embedded) await touchIndex();

  log.info('Article synced to index', { id: article.id, chunkCount, embedded });
  return { indexed: chunkCount > 0, chunkCount };
}

export async function removeArticleFromIndex(articleId: string): Promise<void> {
  const previous = await findSource('article', articleId);
  if (!previous) return;

  await removeSource(previous);
  await touchIndex();
  log.info('Article removed from index', { id: articleId });
}

// ============================================================================
// RETRIEVAL — Memory-bounded search
// ============================================================================

export interface RetrieveOptions {
  /**
   * The agent asking. KB entries scoped to specific agents are only returned
   * to those agents; articles and `all`-scoped entries go to everyone.
   */
  agentId?: string;
}

interface SearchSource {
  sourceType: RagSourceType;
  sourceId: string;
  chunkCount: number;
  boost: number;
}

function passageId({ source, chunkIndex }: { source: SearchSource; chunkIndex: number }): string {
  return `${sourceKey(source.sourceType, source.sourceId)}:${chunkIndex}`;
}

function isVisibleToAgent(scope: 'all' | string[] | undefined, agentId?: string): boolean {
  if (!scope || scope === 'all') return true;
  if (!agentId) return true;
  return scope.includes(agentId);
}

function priorityBoost(priority: number | undefined): number {
  const p = typeof priority === 'number' ? priority : DEFAULT_PRIORITY;
  return 1 + (p - DEFAULT_PRIORITY) * PRIORITY_BOOST_PER_POINT;
}

/**
 * Retrieve the most relevant chunks for a given query, across published
 * articles and live knowledge base entries.
 *
 * Memory strategy:
 *   1. Load ONLY embedding vectors (256 floats each ≈ 2 KB) — no text
 *   2. Compute similarity, keep a bounded top-K scoring list
 *   3. Fetch full text ONLY for the top-K winners
 */
export async function retrieveContext(
  query: string,
  options: RetrieveOptions = {},
): Promise<RetrievedContext[]> {
  try {
    const { sources: indexed } = await loadSources('vasco retrieval');

    const sources: SearchSource[] = indexed
      .filter((s) => s.sourceType === 'article' || isVisibleToAgent(s.agentScope, options.agentId))
      .map((s) => ({
        sourceType: s.sourceType,
        sourceId: s.sourceId,
        chunkCount: s.chunkCount,
        boost: s.sourceType === 'kb' ? priorityBoost(s.priority) : 1,
      }));
    if (sources.length === 0) return [];

    // Generate query embedding (256-dim)
    const [queryEmbedding] = await generateEmbeddings([query]);

    // Scored candidates — bounded to keep memory flat
    const MAX_CANDIDATES = TOP_K * 3;
    let scored: Array<{ source: SearchSource; chunkIndex: number; score: number }> = [];

    // Load a few full batches at a time, score, release. A request per source
    // was one for every published article, in a row, before each answer.
    const passages = sources.flatMap((source) =>
      Array.from({ length: source.chunkCount }, (_, chunkIndex) => ({ source, chunkIndex })),
    );
    for (const group of inBatches(passages, KV_BATCH * SEARCH_READS)) {
      const reads = inBatches(group.map(passageId), KV_BATCH).map((ids) => embRepo.getMany(ids));
      (await Promise.all(reads)).flat().forEach((emb, i) => {
        if (!emb?.embedding) return;
        const score = cosineSimilarity(queryEmbedding, emb.embedding) * group[i].source.boost;
        if (score >= MIN_SIMILARITY) scored.push({ ...group[i], score });
      });

      // Prune scored list after each group to keep memory bounded
      if (scored.length > MAX_CANDIDATES) {
        scored.sort((a, b) => b.score - a.score);
        scored = scored.slice(0, TOP_K);
      }
    }

    // Final sort and select top-K
    scored.sort((a, b) => b.score - a.score);
    const topK = scored.slice(0, TOP_K);
    if (topK.length === 0) return [];

    // NOW fetch only the text for the winning chunks
    const chunkTexts = await chunkRepo.getMany(topK.map(passageId));

    const results: RetrievedContext[] = [];
    for (let i = 0; i < topK.length; i++) {
      const chunk = chunkTexts[i];
      if (!chunk) continue;
      results.push({
        text: chunk.text,
        articleTitle: chunk.articleTitle,
        articleSlug: chunk.articleSlug,
        score: topK[i].score,
        sourceType: topK[i].source.sourceType,
        sourceId: topK[i].source.sourceId,
        ...(chunk.sourceUrl ? { sourceUrl: chunk.sourceUrl } : {}),
      });
    }

    return results;
  } catch (err) {
    log.error('RAG retrieval error (returning empty context)', err);
    return [];
  }
}
