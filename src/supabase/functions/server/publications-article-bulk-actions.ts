/**
 * Bulk article delete and archive
 * ===============================
 *
 * WHY THIS EXISTS (2026-10-01)
 * ----------------------------
 * The Articles list's "Delete selected" used to loop `DELETE /articles/:id`
 * one id at a time and refetch the entire article list twice after each one.
 * Deleting 120 drafts took 7.5 minutes: every id paid its own CORS preflight
 * (the browser caches a preflight per URL, and every id is a new URL) and its
 * own ~2 s request, while 225 full-list refetches ran alongside. The rows did
 * not leave the screen until the loop ended and the refresh spinner never
 * stopped. "Archive selected" looped the same way. Both now do the work in a
 * handful of round-trips.
 *
 * LIVE ARTICLES ARE NEVER DELETED HERE
 * ------------------------------------
 * A published article is reported back as `kept` and left alone; deleting one
 * stays a deliberate, one-at-a-time act through `DELETE /articles/:id`. The
 * check is enforced twice: once on the rows as read, and again inside the
 * DELETE statement itself (`removeManyUnless`), so an article the scheduler
 * publishes between the read and the delete is kept as well.
 *
 * Archive keeps the content, so it does take published articles, as the
 * single archive always has: they leave the public site (one rebuild for the
 * batch) and Vasco's index.
 */

import { createModuleLogger } from './stderr-logger.ts';
import { AdminAuditService } from './admin-audit-service.ts';
import { removeArticlesFromIndexInBackground } from './vasco-index-sync.ts';
import {
  ARTICLE_TAG_LINK_NAMESPACE,
  articleTagLinks,
  articles,
  deletedArticles,
} from './repositories/articles-repository.ts';
import type { Article, DeletedArticleRecord } from './publications-route-helpers.ts';
import { triggerSiteRebuild } from './site-rebuild-trigger.ts';

const log = createModuleLogger('publications-article-bulk-actions');

/**
 * Keys per KV round-trip. `getMany` and the deletes put every key into the
 * request URL (`key=in.(…)`); 50 article keys is about 2.5 kB of URL, where a
 * full 200-id request would be about 9 kB and risk a proxy's URL limit.
 */
const KV_BATCH_SIZE = 50;

/** Per-article tag-link lookups in flight at once. */
const TAG_LINK_LOOKUP_CONCURRENCY = 10;

export interface BulkDeleteArticlesResult {
  /** Deleted by this call. */
  deleted: string[];
  /** Published (live) articles, left untouched. */
  kept: string[];
  /** Already gone: deleted earlier, or never existed. Safe to treat as deleted. */
  notFound: string[];
}

export interface BulkArchiveArticlesResult {
  /** Archived now, or already archived before this call. */
  archived: string[];
  /** No such article (deleted, or never existed). */
  notFound: string[];
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function removeTagLinks(articleIds: readonly string[]): Promise<void> {
  const linkIds: string[] = [];
  for (const batch of chunk(articleIds, TAG_LINK_LOOKUP_CONCURRENCY)) {
    const rows = await Promise.all(
      batch.map((id) => articleTagLinks.listWithKeys('bulk article delete: tag links', `${id}:`)),
    );
    for (const row of rows.flat()) {
      linkIds.push(row.key.slice(ARTICLE_TAG_LINK_NAMESPACE.length));
    }
  }
  for (const batch of chunk(linkIds, KV_BATCH_SIZE)) {
    await articleTagLinks.removeMany(batch);
  }
}

/** Read each distinct id once, in batches, keyed by the id that was asked for. */
async function readArticles(ids: readonly string[]): Promise<{
  found: Array<{ id: string; article: Article }>;
  notFound: string[];
}> {
  const found: Array<{ id: string; article: Article }> = [];
  const notFound: string[] = [];
  for (const batch of chunk([...new Set(ids)], KV_BATCH_SIZE)) {
    const rows = await articles.getMany(batch);
    rows.forEach((article, i) => {
      if (article) found.push({ id: batch[i], article });
      else notFound.push(batch[i]);
    });
  }
  return { found, notFound };
}

export async function bulkDeleteArticles(
  ids: readonly string[],
  actorId: string,
): Promise<BulkDeleteArticlesResult> {
  const { found, notFound } = await readArticles(ids);

  const kept = found.filter((f) => f.article.status === 'published').map((f) => f.id);
  const candidates = found.filter((f) => f.article.status !== 'published');

  // Tombstones go in BEFORE the delete. The delete is the one step that cannot
  // be repeated: once a row is gone, a retry of this request (the API client
  // retries a 5xx) reads it as `notFound` and no longer has its title or slug
  // to record. Written first, every removed article already has its tombstone
  // whichever later step fails, and the cleanup below runs over `notFound`
  // too, so a retry finishes what a failed attempt started.
  const deletedAt = new Date().toISOString();
  for (const batch of chunk(candidates, KV_BATCH_SIZE)) {
    await deletedArticles.putMany(
      batch.map(({ id, article }): [string, DeletedArticleRecord] => [
        id,
        {
          id,
          title: article.title,
          slug: article.slug,
          published_at: article.published_at ?? null,
          deleted_at: deletedAt,
          deleted_by: actorId,
          previous_status: article.status,
        },
      ]),
    );
  }

  const removed = new Set<string>();
  for (const batch of chunk(candidates, KV_BATCH_SIZE)) {
    const ids = await articles.removeManyUnless(
      batch.map((c) => c.id),
      { field: 'status', equals: 'published' },
    );
    ids.forEach((id) => removed.add(id));
  }

  const deleted = candidates.filter((c) => removed.has(c.id));
  // A candidate the guarded delete did not remove changed under us — most
  // likely published by the scheduler — so it is reported as kept.
  for (const c of candidates) {
    if (!removed.has(c.id)) kept.push(c.id);
  }

  // No live article may carry a tombstone: the engagement reports would show
  // it as deleted. That covers the candidates just kept, and any article an
  // earlier, failed attempt tombstoned before it was published.
  for (const batch of chunk(kept, KV_BATCH_SIZE)) {
    await deletedArticles.removeMany(batch);
  }

  const deletedIds = deleted.map((d) => d.id);
  // Idempotent, so safe over ids an earlier attempt already removed.
  const gone = [...deletedIds, ...notFound];
  if (gone.length === 0) {
    return { deleted: [], kept, notFound };
  }
  await removeTagLinks(gone);
  await removeArticlesFromIndexInBackground(gone, 'article_bulk_deleted');

  // One entry for the whole batch. Audit keys are `<timestamp>:<actorId>`, so
  // one entry per article written in the same millisecond would overwrite
  // each other. `notFound` is recorded because, on a retry, it holds the
  // articles the failed attempt removed.
  await AdminAuditService.record({
    actorId,
    actorRole: 'admin',
    category: 'configuration',
    action: 'articles_bulk_deleted',
    summary: `${deleted.length} article(s) deleted in bulk`,
    severity: 'warning',
    entityType: 'article',
    metadata: {
      deletedAt,
      articles: deleted.map(({ id, article }) => ({
        id,
        title: article.title,
        previousStatus: article.status,
      })),
      kept,
      notFound,
    },
  }).catch(() => {});

  log.info('Bulk article delete', {
    deleted: deleted.length,
    kept: kept.length,
    notFound: notFound.length,
  });

  return { deleted: deletedIds, kept, notFound };
}

/** Null, and nothing archived, if the caller may not archive one of them. */
export async function bulkArchiveArticles(
  ids: readonly string[],
  actorId: string,
  mayNot: (article: Article) => boolean,
): Promise<BulkArchiveArticlesResult | null> {
  const { found, notFound } = await readArticles(ids);
  if (found.some(({ article }) => mayNot(article))) return null;

  const alreadyArchived = found.filter((f) => f.article.status === 'archived').map((f) => f.id);
  const toArchive = found.filter((f) => f.article.status !== 'archived');
  if (found.length === 0) {
    return { archived: [], notFound };
  }

  // Before the writes, for the same reason the delete writes tombstones
  // first: a retry after a partial failure finds the first batches already
  // archived and could no longer tell they had been live. A rebuild that finds
  // nothing changed is harmless; the hook coalesces repeats.
  const wasLive = toArchive.filter((a) => a.article.status === 'published');
  if (wasLive.length > 0) {
    triggerSiteRebuild(`articles_bulk_archived:${wasLive.length}`);
  }

  // The same read-modify-write the single archive route does, batched.
  const now = new Date().toISOString();
  for (const batch of chunk(toArchive, KV_BATCH_SIZE)) {
    await articles.putMany(
      batch.map(({ id, article }): [string, Article] => [
        id,
        { ...article, status: 'archived', updated_at: now },
      ]),
    );
  }

  const archivedIds = toArchive.map((a) => a.id);
  const allArchived = [...archivedIds, ...alreadyArchived];
  // Archived content must stop being retrievable by Vasco. For an article that
  // is not published this is all `syncArticle` would do anyway, and it is a
  // no-op for one that was never indexed — which is what makes it safe to run
  // over `alreadyArchived`, where a retry finds what a failed attempt wrote.
  await removeArticlesFromIndexInBackground(allArchived, 'article_bulk_archived');

  await AdminAuditService.record({
    actorId,
    actorRole: 'admin',
    category: 'configuration',
    action: 'articles_bulk_archived',
    summary: `${toArchive.length} article(s) archived in bulk`,
    severity: 'warning',
    entityType: 'article',
    metadata: {
      archivedAt: now,
      articles: toArchive.map(({ id, article }) => ({
        id,
        title: article.title,
        previousStatus: article.status,
      })),
      alreadyArchived,
      notFound,
    },
  }).catch(() => {});

  log.info('Bulk article archive', {
    archived: toArchive.length,
    wasLive: wasLive.length,
    alreadyArchived: alreadyArchived.length,
    notFound: notFound.length,
  });

  return { archived: allArchived, notFound };
}
