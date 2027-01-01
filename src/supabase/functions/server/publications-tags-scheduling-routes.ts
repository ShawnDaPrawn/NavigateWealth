/**
 * publications-tags-scheduling-routes.ts — article tags + scheduled-publish cron
 * (Phase 5c).
 * ============================================================================
 *
 * Extracted verbatim from publications-routes.ts; mounted via
 * `publications.route('/', tagsSchedulingRoutes)`. Owns tag CRUD/links and the
 * scheduled-publishing cron (which publishes due articles and kicks their
 * notification blast). Behaviour-preserving; the publications route contract
 * suite + `deno check` guard the move.
 */
import { Hono } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import {
  createArticleNotificationQueueFailedCampaign,
  getArticleNotificationCampaign,
  processArticleNotificationJobs,
  sendArticlePublishedNotificationsBlastThenRetryQueue,
} from './publications-notification-service.ts';
import {
  generateSlug,
  kickArticleNotificationJob,
  isAuthorizedPublicationsCronRequest,
  PUBLICATIONS_CRON_SHARED_HEADER,
  type Article,
  type ArticleTag,
  type ArticleTagLink,
} from './publications-route-helpers.ts';
import { replaceArticle } from './repositories/articles-repository.ts';
import { notText } from './shared-validation-utils.ts';
import { triggerSiteRebuild } from './site-rebuild-trigger.ts';
import { syncArticleIndexInBackground } from './vasco-index-sync.ts';
import { requireAdmin } from './auth-mw.ts';
import { stripBearerPrefix } from './bearer-token.ts';

const log = createModuleLogger('publications-tags-scheduling-routes');

const tagsSchedulingRoutes = new Hono();

// ============================================================================
// TAGS ROUTES
// ============================================================================

tagsSchedulingRoutes.get('/tags', async (c) => {
  try {
    const tags = await kv.getByPrefix('article_tag:');
    return c.json({ success: true, data: tags });
  } catch (error) {
    log.error('Error fetching tags', error);
    return c.json({ success: false, error: 'Failed to fetch tags' }, 500);
  }
});

tagsSchedulingRoutes.post('/tags', requireAdmin, async (c) => {
  try {
    const body = await c.req.json();
    const wrong = notText(body, 'name');
    if (wrong) return c.json({ success: false, error: wrong }, 400);
    const { name } = body;

    if (!name) {
      return c.json({ success: false, error: 'Name is required' }, 400);
    }

    const id = crypto.randomUUID();
    const slug = generateSlug(name);
    const now = new Date().toISOString();

    const tag: ArticleTag = {
      id,
      name,
      slug,
      created_at: now,
      updated_at: now,
    };

    await kv.set(`article_tag:${id}`, tag);

    return c.json({ success: true, data: tag }, 201);
  } catch (error) {
    log.error('Error creating tag', error);
    return c.json({ success: false, error: 'Failed to create tag' }, 500);
  }
});

tagsSchedulingRoutes.post('/articles/:articleId/tags/:tagId', requireAdmin, async (c) => {
  try {
    const articleId = c.req.param('articleId')!;
    const tagId = c.req.param('tagId')!;

    const link: ArticleTagLink = {
      article_id: articleId,
      tag_id: tagId,
    };

    await kv.set(`article_tag_link:${articleId}:${tagId}`, link);

    return c.json({ success: true, data: link }, 201);
  } catch (error) {
    log.error('Error linking tag', error);
    return c.json({ success: false, error: 'Failed to link tag' }, 500);
  }
});

tagsSchedulingRoutes.delete('/articles/:articleId/tags/:tagId', requireAdmin, async (c) => {
  try {
    const articleId = c.req.param('articleId')!;
    const tagId = c.req.param('tagId')!;

    await kv.del(`article_tag_link:${articleId}:${tagId}`);

    return c.json({ success: true });
  } catch (error) {
    log.error('Error unlinking tag', error);
    return c.json({ success: false, error: 'Failed to unlink tag' }, 500);
  }
});

tagsSchedulingRoutes.get('/articles/:articleId/tags', async (c) => {
  try {
    const articleId = c.req.param('articleId')!;
    const links = await kv.getByPrefix(`article_tag_link:${articleId}:`);

    const tags = [];
    for (const link of links) {
      const tag = await kv.get(`article_tag:${link.tag_id}`);
      if (tag) {
        tags.push(tag);
      }
    }

    return c.json({ success: true, data: tags });
  } catch (error) {
    log.error('Error fetching article tags', error);
    return c.json({ success: false, error: 'Failed to fetch article tags' }, 500);
  }
});

// ============================================================================
// SCHEDULED PUBLISHING (Cron Job)
// ============================================================================

/**
 * Publishes every scheduled article whose time has come, and emails its subscribers when
 * that was asked for. Returns the titles published.
 *
 * The list is read once, but the emails can take minutes. So each article is claimed just
 * before it goes live: the write goes through only while the stored article is still the
 * one that was read. One that was unscheduled or deleted in the meantime, or taken by an
 * overlapping run, is left alone. One that was edited is still due on the next run.
 */
async function publishDueArticles(): Promise<string[]> {
  // Only the scheduled ones, filtered in Postgres against the partial index
  // from migration 20260914083818. Reading every article to find the handful
  // that are due cost ~950 MB a day and found nothing on almost every tick
  // (docs/INCIDENTS.md, 2026-09-13).
  const scheduled: Article[] = await kv.getByPrefixWhereFieldEquals(
    'article:',
    'status',
    'scheduled',
  );
  const published: string[] = [];

  for (const article of scheduled) {
    // The query above already restricts this to scheduled articles. The
    // status check stays anyway: publishing a draft to the public site is not
    // something to leave resting on one filter expression being right. If you
    // are tempted to drop the Postgres filter because this check makes it
    // look redundant, read the incident note above first.
    const now = new Date();
    if (article.status !== 'scheduled' || !article.scheduled_for) continue;
    if (!(new Date(article.scheduled_for) <= now)) continue;

    const live: Article = {
      ...article,
      status: 'published',
      published_at: article.scheduled_for,
      scheduled_for: undefined,
      notify_on_publish: undefined,
      updated_at: now.toISOString(),
    };
    if (!(await replaceArticle(article, live))) {
      log.warn(`Scheduled article ${article.id} changed before it could be published; skipped`);
      continue;
    }
    published.push(live.title);
    // Before the emails: a worker that dies while sending must not cost the rebuild too.
    triggerSiteRebuild(`scheduled_article_published:${live.id}`);
    await syncArticleIndexInBackground(live, 'scheduled_article_published');

    // Default true for articles scheduled before the choice existed.
    if (article.notify_on_publish === false) {
      log.info(`Skipping email notifications for scheduled article ${live.id}: not asked for`);
      continue;
    }
    const { id, title, slug, excerpt } = live;
    try {
      const publishResult = await sendArticlePublishedNotificationsBlastThenRetryQueue({
        id,
        title,
        slug,
        excerpt,
      });
      let notificationJob = publishResult.retryJob;
      if (notificationJob && notificationJob.recipientCount > 0) {
        notificationJob = (await kickArticleNotificationJob(notificationJob.id)) ?? notificationJob;
      }
      const notificationCampaign =
        publishResult.publishCampaign ??
        (notificationJob ? await getArticleNotificationCampaign(notificationJob.id) : null);
      log.info(`Scheduled article notifications complete for ${id}`, {
        recipientCount: publishResult.blast.recipientCount,
        notificationJobId: notificationJob?.id ?? null,
        notificationCampaignId: notificationCampaign?.id ?? null,
        notificationCampaignStatus: notificationCampaign?.status ?? null,
        status: notificationJob?.status ?? null,
      });
    } catch (notificationError) {
      log.error(`Failed to send notifications for scheduled article ${id}`, notificationError);
      await createArticleNotificationQueueFailedCampaign(
        { id, title, slug, excerpt },
        {
          lastError:
            notificationError instanceof Error
              ? notificationError.message
              : 'Notification delivery failed',
        },
      );
    }
  }

  return published;
}

/**
 * POST /cron/process-scheduled
 * Cron-safe endpoint for scheduled article publishing.
 * Authenticated via a Supabase JWT plus the shared publications cron header,
 * or directly via SUPABASE_SERVICE_ROLE_KEY / SUPER_ADMIN_PASSWORD.
 */
tagsSchedulingRoutes.post('/cron/process-scheduled', async (c) => {
  try {
    const authHeader = c.req.header('Authorization') || '';
    const token = stripBearerPrefix(authHeader);
    const sharedCronToken = c.req.header(PUBLICATIONS_CRON_SHARED_HEADER) || '';

    if (!(await isAuthorizedPublicationsCronRequest(token, sharedCronToken))) {
      return c.json({ error: 'Unauthorized - cron auth required' }, 401);
    }

    log.info('CRON: Processing scheduled articles');
    const published = await publishDueArticles();
    log.info(`CRON: Processed ${published.length} scheduled article(s)`, { published });
    const notificationResult = await processArticleNotificationJobs({
      mode: 'cron',
    });

    return c.json({
      success: true,
      data: {
        processed: published.length,
        published,
        notificationJobs: notificationResult,
      },
      message: `Processed ${published.length} scheduled articles`,
    });
  } catch (error) {
    log.error('CRON: Error processing scheduled articles', error);
    return c.json({ success: false, error: 'Failed to process scheduled articles' }, 500);
  }
});

tagsSchedulingRoutes.post('/process-scheduled', requireAdmin, async (c) => {
  try {
    const { length: processed } = await publishDueArticles();

    return c.json({
      success: true,
      data: { processed },
      message: `Processed ${processed} scheduled articles`,
    });
  } catch (error) {
    log.error('Error processing scheduled articles', error);
    return c.json({ success: false, error: 'Failed to process scheduled articles' }, 500);
  }
});

export default tagsSchedulingRoutes;
