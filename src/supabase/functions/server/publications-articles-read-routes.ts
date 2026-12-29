/**
 * publications-articles-read-routes.ts — article read surface: list, by-id,
 * by-slug, and legacy /slug (Phase 7 max-lines split). Extracted verbatim from
 * publications-articles-routes.ts; mounted via
 * `articlesRoutes.route('/', articlesReadRoutes)`. Pure kv reads — no auth
 * middleware (published-article reads are public).
 *
 * PUBLISHED ONLY, unless the caller is an admin. `GET /articles` and
 * `GET /articles/:id` used to return drafts, scheduled and archived articles
 * to anyone who simply left out `?status=published`; the slug routes already
 * restricted themselves. The admin check runs only when a request could
 * return unpublished content, so the public site's `status=published` reads
 * pay nothing for it.
 *
 * PUBLIC FIELDS ONLY, unless the caller is an admin. Everyone else gets
 * `toPublicArticle`, an allow-list: the records also hold the research
 * pipeline's `internal_*` notes and source attributions, which these reads
 * used to hand to anyone. Because a `status=published` list read is never
 * auth-checked (above), it gets the public view even from an admin. The admin
 * publications module lists without a status filter, so it is identified and
 * still gets full records.
 *
 * `GET /articles?view=cards` LEAVES THE TEXTS OUT. The public library, the
 * featured and the related lists show titles and pictures, and the texts made
 * the answer ten times as large. Whoever needs them asks without it.
 */
import { Hono } from 'npm:hono';
import type { Context } from 'npm:hono';
import { getAuthContext } from './auth-mw.ts';
import { isPlatformAdminRole } from './client-access.ts';
import {
  articles as articleStore,
  articleCategories,
  articleTypes,
  articleLabelMap,
  listArticleCandidates,
  findArticleBySlug,
} from './repositories/articles-repository.ts';
import { createModuleLogger } from './stderr-logger.ts';
import {
  type Article,
  type ArticleCategory,
  type ArticleType,
  toArticleCard,
  toPublicArticle,
} from './publications-route-helpers.ts';

const log = createModuleLogger('publications-articles-read-routes');

const articlesReadRoutes = new Hono();

/** True only for a valid admin session. Never throws: anything else is public. */
async function callerIsAdmin(c: Context): Promise<boolean> {
  if (!c.req.header('Authorization')) return false;
  try {
    return isPlatformAdminRole((await getAuthContext(c)).role);
  } catch {
    return false;
  }
}

function withLabels(
  article: Article,
  category?: ArticleCategory | null,
  type?: ArticleType | null,
) {
  return {
    ...article,
    category_name: category?.name || 'Uncategorized',
    category_slug: category?.slug || 'uncategorized',
    type_name: type?.name || 'Article',
    type_slug: type?.slug || 'article',
  };
}

articlesReadRoutes.get('/articles', async (c) => {
  try {
    const requestedStatus = c.req.query('status');
    const isAdmin = requestedStatus !== 'published' && (await callerIsAdmin(c));
    const status = isAdmin ? requestedStatus : 'published';
    const type_id = c.req.query('type_id');
    const category_id = c.req.query('category_id');
    const search = c.req.query('search');
    const is_featured = c.req.query('is_featured');
    const page = parseInt(c.req.query('page') || '1');
    const limit = parseInt(c.req.query('limit') || '1000');
    const asCards = c.req.query('view') === 'cards';

    // Keep the three independent reads parallel. Waiting for the list before
    // fetching labels adds a round trip on every public page.
    const [rawArticles, categories, types] = await Promise.all([
      listArticleCandidates(status, is_featured === 'true'),
      articleLabelMap(articleCategories),
      articleLabelMap(articleTypes),
    ]);

    let articles = rawArticles;

    // Apply filters
    if (status) {
      articles = articles.filter((a: Article) => a.status === status);
    }

    if (type_id) {
      articles = articles.filter((a: Article) => a.type_id === type_id);
    }

    if (category_id) {
      articles = articles.filter((a: Article) => a.category_id === category_id);
    }

    if (is_featured === 'true') {
      articles = articles.filter((a: Article) => a.is_featured === true);
    }

    if (search) {
      const searchLower = search.toLowerCase();
      articles = articles.filter(
        (a: Article) =>
          a.title.toLowerCase().includes(searchLower) ||
          a.excerpt?.toLowerCase().includes(searchLower) ||
          a.subtitle?.toLowerCase().includes(searchLower),
      );
    }

    // Sort by published_at or created_at (newest first)
    articles.sort((a: Article, b: Article) => {
      const dateA = new Date(a.published_at || a.created_at).getTime();
      const dateB = new Date(b.published_at || b.created_at).getTime();
      return dateB - dateA;
    });

    // Only copy and enrich the requested page. The total covers all matches.
    const total = articles.length;
    const startIndex = (page - 1) * limit;
    const paginatedArticles = articles
      .slice(startIndex, startIndex + limit)
      .map((article) =>
        withLabels(article, categories.get(article.category_id), types.get(article.type_id)),
      );

    return c.json({
      success: true,
      data: asCards
        ? paginatedArticles.map(toArticleCard)
        : isAdmin
          ? paginatedArticles
          : paginatedArticles.map(toPublicArticle),
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    log.error('Error fetching articles', error);
    return c.json({ success: false, error: 'Failed to fetch articles' }, 500);
  }
});

articlesReadRoutes.get('/articles/:id', async (c) => {
  try {
    const id = c.req.param('id')!;
    const article = await articleStore.get(id);
    if (!article) {
      return c.json({ success: false, error: 'Article not found' }, 404);
    }

    // Unlike the list, this always asks: the admin editor reads published
    // articles here too, and needs the full record. The public site reads by
    // slug, so the check costs it nothing.
    const isAdmin = await callerIsAdmin(c);

    // An unpublished article does not exist as far as the public is concerned.
    if (article.status !== 'published' && !isAdmin) {
      return c.json({ success: false, error: 'Article not found' }, 404);
    }

    return c.json({ success: true, data: isAdmin ? article : toPublicArticle(article) });
  } catch (error) {
    log.error('Error fetching article', error);
    return c.json({ success: false, error: 'Failed to fetch article' }, 500);
  }
});

async function readBySlug(c: Context) {
  try {
    const article = await findArticleBySlug(c.req.param('slug')!);
    if (!article || article.status !== 'published') {
      return c.json({ success: false, error: 'Article not found' }, 404);
    }

    // Look up only the two labels this article references, after visibility
    // is known. Unpublished or missing articles never trigger extra reads.
    const [category, type] = await Promise.all([
      article.category_id ? articleCategories.get(article.category_id) : null,
      article.type_id ? articleTypes.get(article.type_id) : null,
    ]);
    return c.json({ success: true, data: toPublicArticle(withLabels(article, category, type)) });
  } catch (error) {
    log.error('Error fetching article by slug', error);
    return c.json({ success: false, error: 'Failed to fetch article' }, 500);
  }
}

articlesReadRoutes.get('/articles/by-slug/:slug', readBySlug);
articlesReadRoutes.get('/articles/slug/:slug', readBySlug);

export default articlesReadRoutes;
