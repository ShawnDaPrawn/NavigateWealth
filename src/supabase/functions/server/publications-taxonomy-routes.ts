/**
 * publications-taxonomy-routes.ts — article categories + types CRUD (Phase 5c).
 * ============================================================================
 *
 * Extracted verbatim from publications-routes.ts; mounted via
 * `publications.route('/', taxonomyRoutes)`. Behaviour-preserving; the
 * publications route contract suite + `deno check` guard the move.
 */
import { Hono } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { generateSlug } from './publications-route-helpers.ts';
import type { Article, ArticleCategory, ArticleType } from './publications-route-helpers.ts';
import {
  articleCategories,
  articleTypes,
  countArticlesWith,
} from './repositories/articles-repository.ts';
import { requireAdmin } from './auth-mw.ts';
import { notText } from './shared-validation-utils.ts';

const log = createModuleLogger('publications-taxonomy-routes');

const taxonomyRoutes = new Hono();

type Named = { name?: string; slug?: string };

/** The slug somebody typed counts; without one, a new name brings its own. */
function slugFor(body: Named, existing?: Named): string {
  if (body.slug) return generateSlug(body.slug);
  if (body.name && body.name !== existing?.name) return generateSlug(body.name);
  return existing?.slug ?? '';
}

/**
 * Why a category or type has to stay, or null. An article keeps only its id: once
 * the category is gone the website calls every article in it "Uncategorized", and
 * nothing is left to say where each of them belonged.
 */
async function reasonToKeep(
  field: 'category_id' | 'type_id',
  id: string,
  words: { are: string; another: string },
): Promise<string | null> {
  const count = await countArticlesWith(field, id);
  if (count === 0) return null;
  const [articles, them] = count === 1 ? ['1 article is', 'it'] : [`${count} articles are`, 'them'];
  return `${articles} ${words.are}. Give ${them} ${words.another} first, or make this one inactive.`;
}

// ============================================================================
// CATEGORIES ROUTES
// ============================================================================

taxonomyRoutes.get('/categories', async (c) => {
  try {
    const [categories, articles] = await Promise.all([
      kv.getByPrefix('article_category:'),
      kv.getByPrefix('article:'),
    ]);

    // Filter only published articles for counts
    const publishedArticles = articles.filter((a: Article) => a.status === 'published');

    // Add article counts to each category
    const categoriesWithCounts = categories.map((category: ArticleCategory) => {
      const article_count = publishedArticles.filter(
        (a: Article) => a.category_id === category.id,
      ).length;

      return {
        ...category,
        article_count,
      };
    });

    // Sort by sort_order
    categoriesWithCounts.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));

    return c.json({ success: true, data: categoriesWithCounts });
  } catch (error) {
    log.error('Error fetching categories', error);
    return c.json({ success: false, error: 'Failed to fetch categories' }, 500);
  }
});

taxonomyRoutes.get('/categories/:id', async (c) => {
  try {
    const id = c.req.param('id')!;
    const category = await kv.get(`article_category:${id}`);

    if (!category) {
      return c.json({ success: false, error: 'Category not found' }, 404);
    }

    return c.json({ success: true, data: category });
  } catch (error) {
    log.error('Error fetching category', error);
    return c.json({ success: false, error: 'Failed to fetch category' }, 500);
  }
});

taxonomyRoutes.post('/categories', requireAdmin, async (c) => {
  try {
    const body = await c.req.json();
    const wrong = notText(body, 'name', 'slug');
    if (wrong) return c.json({ success: false, error: wrong }, 400);
    const { name, description, icon_key, sort_order, is_active = true } = body;

    if (!name) {
      return c.json({ success: false, error: 'Name is required' }, 400);
    }

    const id = crypto.randomUUID();
    const slug = slugFor(body);
    const now = new Date().toISOString();

    const category: ArticleCategory = {
      id,
      name,
      slug,
      description,
      icon_key,
      sort_order: sort_order ?? 0,
      is_active,
      created_at: now,
      updated_at: now,
    };

    await kv.set(`article_category:${id}`, category);

    return c.json({ success: true, data: category }, 201);
  } catch (error) {
    log.error('Error creating category', error);
    return c.json({ success: false, error: 'Failed to create category' }, 500);
  }
});

taxonomyRoutes.put('/categories/:id', requireAdmin, async (c) => {
  try {
    const id = c.req.param('id')!;
    const body = await c.req.json();
    const wrong = notText(body, 'name', 'slug');
    if (wrong) return c.json({ success: false, error: wrong }, 400);
    const existing = await kv.get(`article_category:${id}`);

    if (!existing) {
      return c.json({ success: false, error: 'Category not found' }, 404);
    }

    log.info(`Updating category ${id}`, body);

    const updated: ArticleCategory = {
      ...existing,
      ...body,
      id,
      updated_at: new Date().toISOString(),
    };

    updated.slug = slugFor(body, existing);

    await kv.set(`article_category:${id}`, updated);

    log.success(`Category ${id} updated. New sort_order: ${updated.sort_order}`);

    return c.json({ success: true, data: updated });
  } catch (error) {
    log.error('Error updating category', error);
    return c.json({ success: false, error: 'Failed to update category' }, 500);
  }
});

taxonomyRoutes.delete('/categories/:id', requireAdmin, async (c) => {
  try {
    const id = c.req.param('id')!;
    if (!(await articleCategories.get(id))) {
      return c.json({ success: false, error: 'Category not found' }, 404);
    }
    const reason = await reasonToKeep('category_id', id, {
      are: 'in this category',
      another: 'another category',
    });
    if (reason) return c.json({ success: false, error: reason }, 409);
    await kv.del(`article_category:${id}`);
    return c.json({ success: true });
  } catch (error) {
    log.error('Error deleting category', error);
    return c.json({ success: false, error: 'Failed to delete category' }, 500);
  }
});

// ============================================================================
// TYPES ROUTES
// ============================================================================

taxonomyRoutes.get('/types', async (c) => {
  try {
    const types = await kv.getByPrefix('article_type:');
    return c.json({ success: true, data: types });
  } catch (error) {
    log.error('Error fetching types', error);
    return c.json({ success: false, error: 'Failed to fetch types' }, 500);
  }
});

taxonomyRoutes.get('/types/:id', async (c) => {
  try {
    const id = c.req.param('id')!;
    const type = await kv.get(`article_type:${id}`);

    if (!type) {
      return c.json({ success: false, error: 'Type not found' }, 404);
    }

    return c.json({ success: true, data: type });
  } catch (error) {
    log.error('Error fetching type', error);
    return c.json({ success: false, error: 'Failed to fetch type' }, 500);
  }
});

taxonomyRoutes.post('/types', requireAdmin, async (c) => {
  try {
    const body = await c.req.json();
    const wrong = notText(body, 'name', 'slug');
    if (wrong) return c.json({ success: false, error: wrong }, 400);
    const { name, description, sort_order, is_active = true } = body;

    if (!name) {
      return c.json({ success: false, error: 'Name is required' }, 400);
    }

    const id = crypto.randomUUID();
    const slug = slugFor(body);
    const now = new Date().toISOString();

    const type: ArticleType = {
      id,
      name,
      slug,
      description,
      sort_order: sort_order ?? 0,
      is_active,
      created_at: now,
      updated_at: now,
    };

    await kv.set(`article_type:${id}`, type);

    return c.json({ success: true, data: type }, 201);
  } catch (error) {
    log.error('Error creating type', error);
    return c.json({ success: false, error: 'Failed to create type' }, 500);
  }
});

taxonomyRoutes.put('/types/:id', requireAdmin, async (c) => {
  try {
    const id = c.req.param('id')!;
    const body = await c.req.json();
    const wrong = notText(body, 'name', 'slug');
    if (wrong) return c.json({ success: false, error: wrong }, 400);
    const existing = await kv.get(`article_type:${id}`);

    if (!existing) {
      return c.json({ success: false, error: 'Type not found' }, 404);
    }

    const updated: ArticleType = {
      ...existing,
      ...body,
      id,
      updated_at: new Date().toISOString(),
    };

    updated.slug = slugFor(body, existing);

    await kv.set(`article_type:${id}`, updated);

    return c.json({ success: true, data: updated });
  } catch (error) {
    log.error('Error updating type', error);
    return c.json({ success: false, error: 'Failed to update type' }, 500);
  }
});

taxonomyRoutes.delete('/types/:id', requireAdmin, async (c) => {
  try {
    const id = c.req.param('id')!;
    if (!(await articleTypes.get(id))) {
      return c.json({ success: false, error: 'Type not found' }, 404);
    }
    const reason = await reasonToKeep('type_id', id, {
      are: 'of this type',
      another: 'another type',
    });
    if (reason) return c.json({ success: false, error: reason }, 409);
    await kv.del(`article_type:${id}`);
    return c.json({ success: true });
  } catch (error) {
    log.error('Error deleting type', error);
    return c.json({ success: false, error: 'Failed to delete type' }, 500);
  }
});

export default taxonomyRoutes;
