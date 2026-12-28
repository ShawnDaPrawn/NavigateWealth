/**
 * Articles repository
 * ===================
 *
 * Added with the bulk article delete. Removing 120 drafts used to mean 120
 * sequential `DELETE /articles/:id` calls, each paying a CORS preflight and
 * five KV round-trips of its own, so the admin's browser sat in the loop for
 * over seven minutes. A batched delete needs batched reads and writes, and the
 * direct-access ratchet is right that those belong here rather than in another
 * hand-rolled `kv.*` loop.
 *
 * Public article reads share this repository. Narrow the database result
 * before transferring article bodies to the function.
 */

import * as kv from '../kv_store.tsx';
import { createKvRepository, type KvRepository } from './kv-repository.ts';
import type {
  Article,
  ArticleCategory,
  ArticleType,
  ArticleTagLink,
  DeletedArticleRecord,
} from '../publications-route-helpers.ts';

const ARTICLE_PREFIX = 'article:';
export const articles = createKvRepository<Article>(ARTICLE_PREFIX);
export const articleCategories = createKvRepository<ArticleCategory>('article_category:');
export const articleTypes = createKvRepository<ArticleType>('article_type:');

/**
 * Replaces an article only while it is still the version that was read. A page view, a
 * colleague's save, the scheduler and a delete all touch the same row, and writing back
 * an older copy undoes whichever came first. False means nothing was written.
 */
export function replaceArticle(read: Article, next: Article): Promise<boolean> {
  return articles.putIf(read.id, next, 'updated_at', read.updated_at);
}

/** These are candidates. The handler still enforces visibility and the boolean flag. */
export function listArticleCandidates(
  status: string | undefined,
  featured: boolean,
): Promise<Article[]> {
  // The featured set is much smaller than the set of all published articles.
  if (featured) return kv.getByPrefixWhereFieldEquals(ARTICLE_PREFIX, 'is_featured', 'true');
  if (status === 'published')
    return kv.getByPrefixWhereFieldEquals(ARTICLE_PREFIX, 'status', 'published');
  return articles.listAll('Admin publications list across all editorial states');
}

/** How many articles carry this category or type, drafts and archived ones included. */
export async function countArticlesWith(
  field: 'category_id' | 'type_id',
  id: string,
): Promise<number> {
  return (await kv.getByPrefixWhereFieldEquals(ARTICLE_PREFIX, field, id)).length;
}

export async function findArticleBySlug(slug: string): Promise<Article | undefined> {
  const found: Article[] = await kv.getByPrefixWhereFieldEquals(ARTICLE_PREFIX, 'slug', slug);
  // Strict comparison even for a malformed record.
  const matches = found.filter((a) => a.slug === slug);
  // The one on the website first: a draft on the same address once hid its page.
  return matches.find((a) => a.status === 'published') ?? matches[0];
}

/** `slug`, or `slug-2`, `slug-3` and so on when another article already has it. */
export async function freeArticleSlug(slug: string): Promise<string> {
  let free = slug;
  for (let n = 2; await findArticleBySlug(free); n++) free = `${slug}-${n}`;
  return free;
}

/** Fetch the two small label dictionaries alongside the list, in bounded pages. */
export async function articleLabelMap<T extends ArticleCategory | ArticleType>(
  repo: KvRepository<T>,
) {
  const labels = new Map<string, T>();
  let cursor: string | undefined;
  do {
    const page = await repo.list({ startAfter: cursor });
    for (const row of page.items) labels.set(row.id, row);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return labels;
}

/**
 * Tombstones for deleted articles. The email-engagement reports read these so
 * a deleted article's send history still carries its title and slug.
 */
export const deletedArticles = createKvRepository<DeletedArticleRecord>('article_deleted:');

export const ARTICLE_TAG_LINK_NAMESPACE = 'article_tag_link:';

/** Keyed `<articleId>:<tagId>`, so `listWithKeys(reason, `${articleId}:`)` finds one article's links. */
export const articleTagLinks = createKvRepository<ArticleTagLink>(ARTICLE_TAG_LINK_NAMESPACE);
