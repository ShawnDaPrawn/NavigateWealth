/**
 * publications-lifecycle-routes.ts — article lifecycle + view/engagement pings
 * (Phase 5c).
 * ============================================================================
 *
 * Extracted verbatim from publications-routes.ts; mounted via
 * `publications.route('/', lifecycleRoutes)`. Owns archive / unarchive /
 * unpublish / schedule / delete / duplicate / increment-views / view plus the
 * public email-open / email-read tracking pings. Behaviour-preserving; the
 * publications route contract suite + `deno check` guard the move.
 */
import { Hono, type Context } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { asyncHandler } from './error.middleware.ts';
import { AdminAuditService } from './admin-audit-service.ts';
import {
  ArticleEmailEngagementEventSchema,
  BulkArticleIdsSchema,
} from './publications-validation.ts';
import { bulkArchiveArticles, bulkDeleteArticles } from './publications-article-bulk-actions.ts';
import { formatZodError } from './shared-validation-utils.ts';
import {
  markArticleEmailOpened,
  markArticleEmailRead,
} from './publications-email-engagement-service.ts';
import {
  generateSlug,
  mayNotPublish,
  type Article,
  type DeletedArticleRecord,
} from './publications-route-helpers.ts';
import { articles, freeArticleSlug, replaceArticle } from './repositories/articles-repository.ts';
import { triggerSiteRebuild } from './site-rebuild-trigger.ts';
import { NOT_GIVEN, requireAdmin } from './auth-mw.ts';
import {
  removeArticleFromIndexInBackground,
  syncArticleIndexInBackground,
} from './vasco-index-sync.ts';

const log = createModuleLogger('publications-lifecycle-routes');

const lifecycleRoutes = new Hono();

/**
 * Move an article on, as it stands when it is written: a page view, a colleague's save and
 * the scheduler touch the same record. Answers how it was and how it is now; null for
 * `next` leaves it alone.
 */
async function moveArticle(id: string, next: (stored: Article) => Article | null) {
  let article: Article | null = null;
  const updated = await articles.change(id, 'updated_at', (stored) => {
    article = stored;
    const moved = next(stored);
    return moved && { ...moved, updated_at: new Date().toISOString() };
  });
  return { article: article as Article | null, updated };
}

for (const path of [
  '/articles/:id/archive',
  '/articles/:id/unarchive',
  '/articles/:id/unpublish',
  '/articles/:id/schedule',
  '/articles/:id',
  '/articles/:id/duplicate',
]) {
  lifecycleRoutes.use(path, requireAdmin);
}

lifecycleRoutes.post('/articles/:id/archive', async (c) => {
  try {
    const id = c.req.param('id')!;
    const refused = (article: Article) => mayNotPublish(c, article.status, 'archived');
    const { article, updated } = await moveArticle(id, (stored) =>
      refused(stored) ? null : { ...stored, status: 'archived' },
    );

    if (!article || !updated) {
      return c.json({ success: false, error: 'Article not found' }, 404);
    }
    if (refused(article)) return c.json(NOT_GIVEN, 403);

    if (article.status === 'published') {
      triggerSiteRebuild(`article_archived:${id}`);
      // Archived content must stop being retrievable by Vasco.
      await syncArticleIndexInBackground(updated, 'article_archived');
    }

    // Audit trail (non-blocking — §12.2)
    AdminAuditService.record({
      actorId: (c.get('userId') as string | undefined) || 'system',
      actorRole: 'admin',
      category: 'configuration',
      action: 'article_archived',
      summary: `Article archived: ${article.title}`,
      severity: 'warning',
      entityType: 'article',
      entityId: id,
      metadata: { previousStatus: article.status },
    }).catch(() => {});

    return c.json({ success: true, data: updated });
  } catch (error) {
    log.error('Error archiving article', error);
    return c.json({ success: false, error: 'Failed to archive article' }, 500);
  }
});

lifecycleRoutes.post('/articles/:id/unarchive', async (c) => {
  try {
    const id = c.req.param('id')!;
    const { article, updated } = await moveArticle(id, (stored) => ({
      ...stored,
      status: 'draft',
    }));

    if (!article || !updated) {
      return c.json({ success: false, error: 'Article not found' }, 404);
    }

    // Audit trail (non-blocking — §12.2)
    AdminAuditService.record({
      actorId: (c.get('userId') as string | undefined) || 'system',
      actorRole: 'admin',
      category: 'configuration',
      action: 'article_unarchived',
      summary: `Article unarchived (restored to draft): ${article.title}`,
      severity: 'info',
      entityType: 'article',
      entityId: id,
    }).catch(() => {});

    return c.json({ success: true, data: updated });
  } catch (error) {
    log.error('Error unarchiving article', error);
    return c.json({ success: false, error: 'Failed to unarchive article' }, 500);
  }
});

lifecycleRoutes.post('/articles/:id/unpublish', async (c) => {
  try {
    const id = c.req.param('id')!;
    // `published_at` stays: it is the article's history.
    const { article, updated } = await moveArticle(id, (stored) => ({
      ...stored,
      status: 'draft',
    }));

    if (!article || !updated) {
      return c.json({ success: false, error: 'Article not found' }, 404);
    }

    triggerSiteRebuild(`article_unpublished:${id}`);
    // Unpublished content must stop being retrievable by Vasco.
    await syncArticleIndexInBackground(updated, 'article_unpublished');

    // Audit trail (non-blocking — §12.2)
    AdminAuditService.record({
      actorId: (c.get('userId') as string | undefined) || 'system',
      actorRole: 'admin',
      category: 'configuration',
      action: 'article_unpublished',
      summary: `Article unpublished (reverted to draft): ${article.title}`,
      severity: 'warning',
      entityType: 'article',
      entityId: id,
      metadata: { originalPublishedAt: article.published_at },
    }).catch(() => {});

    return c.json({ success: true, data: updated });
  } catch (error) {
    log.error('Error unpublishing article', error);
    return c.json({ success: false, error: 'Failed to unpublish article' }, 500);
  }
});

lifecycleRoutes.post('/articles/:id/schedule', async (c) => {
  try {
    const id = c.req.param('id')!;
    const body = await c.req.json();
    const { scheduled_publish_at } = body;

    if (!scheduled_publish_at) {
      return c.json({ success: false, error: 'Scheduled date is required' }, 400);
    }

    const { updated } = await moveArticle(id, (stored) => ({
      ...stored,
      status: 'scheduled',
      scheduled_for: scheduled_publish_at,
    }));

    if (!updated) {
      return c.json({ success: false, error: 'Article not found' }, 404);
    }

    return c.json({ success: true, data: updated });
  } catch (error) {
    log.error('Error scheduling article', error);
    return c.json({ success: false, error: 'Failed to schedule article' }, 500);
  }
});

// Archive many articles in one request — see publications-article-bulk-actions.ts.
lifecycleRoutes.post('/articles/bulk-archive', requireAdmin, async (c) => {
  const parsed = BulkArticleIdsSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json(
      { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
      400,
    );
  }

  try {
    const actorId = (c.get('userId') as string | undefined) || 'system';
    const result = await bulkArchiveArticles(parsed.data.ids, actorId, (article) =>
      mayNotPublish(c, article.status, 'archived'),
    );
    if (!result) return c.json(NOT_GIVEN, 403);
    return c.json({ success: true, data: result });
  } catch (error) {
    log.error('Error bulk archiving articles', error);
    return c.json({ success: false, error: 'Failed to archive articles' }, 500);
  }
});

// Delete many articles in one request. Published articles are kept and
// reported back — see publications-article-bulk-actions.ts.
lifecycleRoutes.post('/articles/bulk-delete', requireAdmin, async (c) => {
  const parsed = BulkArticleIdsSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json(
      { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
      400,
    );
  }

  try {
    const actorId = (c.get('userId') as string | undefined) || 'system';
    const result = await bulkDeleteArticles(parsed.data.ids, actorId);
    return c.json({ success: true, data: result });
  } catch (error) {
    log.error('Error bulk deleting articles', error);
    return c.json({ success: false, error: 'Failed to delete articles' }, 500);
  }
});

lifecycleRoutes.delete('/articles/:id', async (c) => {
  try {
    const id = c.req.param('id')!;
    const article = (await kv.get(`article:${id}`)) as Article | null;

    if (!article) {
      return c.json({ success: false, error: 'Article not found' }, 404);
    }

    const deletedAt = new Date().toISOString();
    const deletedArticle: DeletedArticleRecord = {
      id: article.id,
      title: article.title,
      slug: article.slug,
      published_at: article.published_at ?? null,
      deleted_at: deletedAt,
      deleted_by: 'system',
      previous_status: article.status,
    };

    await kv.set(`article_deleted:${id}`, deletedArticle);
    await kv.del(`article:${id}`);
    await removeArticleFromIndexInBackground(id, 'article_deleted');

    // Also delete any tag links
    const tagLinks = await kv.getByPrefix(`article_tag_link:${id}:`);
    for (const link of tagLinks) {
      await kv.del(`article_tag_link:${id}:${link.tag_id}`);
    }

    if (article.status === 'published') {
      triggerSiteRebuild(`article_deleted:${id}`);
    }

    // Audit trail (non-blocking — §12.2)
    AdminAuditService.record({
      actorId: 'system',
      actorRole: 'admin',
      category: 'configuration',
      action: 'article_deleted',
      summary: `Article deleted: ${article.title}`,
      severity: 'warning',
      entityType: 'article',
      entityId: id,
      metadata: {
        title: article.title,
        previousStatus: article.status,
        deletedAt,
      },
    }).catch(() => {});

    return c.json({ success: true });
  } catch (error) {
    log.error('Error deleting article', error);
    return c.json({ success: false, error: 'Failed to delete article' }, 500);
  }
});

lifecycleRoutes.post('/articles/:id/duplicate', async (c) => {
  try {
    const id = c.req.param('id')!;
    const existing = await kv.get(`article:${id}`);

    if (!existing) {
      return c.json({ success: false, error: 'Article not found' }, 404);
    }

    const newId = crypto.randomUUID();
    const now = new Date().toISOString();

    const duplicated: Article = {
      ...existing,
      id: newId,
      title: `${existing.title} (Copy)`,
      slug: await freeArticleSlug(generateSlug(`${existing.title} (Copy)`)),
      status: 'draft',
      is_featured: false,
      published_at: undefined,
      scheduled_for: undefined,
      created_at: now,
      updated_at: now,
    };

    await kv.set(`article:${newId}`, duplicated);

    return c.json({ success: true, data: duplicated }, 201);
  } catch (error) {
    log.error('Error duplicating article', error);
    return c.json({ success: false, error: 'Failed to duplicate article' }, 500);
  }
});

/**
 * Counts one page view. It is written only over the version that was read: a reader must
 * never put back text an editor has just corrected, or an article just taken down. A view
 * that loses that race is not counted.
 */
async function countView(c: Context) {
  try {
    const article = await articles.get(c.req.param('id')!);

    if (!article) {
      return c.json({ success: false, error: 'Article not found' }, 404);
    }

    const views = article.view_count || 0;
    const counted = await replaceArticle(article, { ...article, view_count: views + 1 });

    return c.json({ success: true, data: { view_count: counted ? views + 1 : views } });
  } catch (error) {
    log.error('Error incrementing views', error);
    return c.json({ success: false, error: 'Failed to increment views' }, 500);
  }
}

lifecycleRoutes.post('/articles/:id/increment-views', (c) => countView(c));

lifecycleRoutes.post('/articles/:id/view', (c) => countView(c));

lifecycleRoutes.post(
  '/email-engagement/open',
  asyncHandler(async (c) => {
    const parsed = ArticleEmailEngagementEventSchema.safeParse(
      await c.req.json().catch(() => ({})),
    );
    if (!parsed.success) {
      return c.json(
        { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
        400,
      );
    }

    const record = await markArticleEmailOpened(parsed.data.token);
    if (!record) {
      return c.json({ success: true, data: { tracked: false } });
    }

    return c.json({
      success: true,
      data: {
        tracked: true,
        articleId: record.articleId,
        openedAt: record.openedAt,
        openCount: record.openCount,
      },
    });
  }),
);

lifecycleRoutes.post(
  '/email-engagement/read',
  asyncHandler(async (c) => {
    const parsed = ArticleEmailEngagementEventSchema.safeParse(
      await c.req.json().catch(() => ({})),
    );
    if (!parsed.success) {
      return c.json(
        { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
        400,
      );
    }

    const record = await markArticleEmailRead(parsed.data.token);
    if (!record) {
      return c.json({ success: true, data: { tracked: false } });
    }

    return c.json({
      success: true,
      data: {
        tracked: true,
        articleId: record.articleId,
        readAt: record.readAt,
        readCount: record.readCount,
      },
    });
  }),
);

export default lifecycleRoutes;
