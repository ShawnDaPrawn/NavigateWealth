/**
 * Linktree Routes - CRUD for company link-in-bio links.
 *
 * KV key pattern:
 *   linktree:links        - JSON array of LinktreeLink[]
 *   linktree:settings     - JSON object of page-level settings
 *   linktree:clicks:<id>  - how often one link was followed
 *
 * Public GET/click endpoints do not require auth. All management endpoints
 * require admin auth in this router.
 */

import { Hono } from 'npm:hono';
import { normalizeNavigateWealthUrl } from '../../../utils/siteOrigin.ts';
import { toLink } from '../../../shared/formatting/webUrl.ts';
import { requireAdmin } from './auth-mw.ts';
import * as kv from './kv_store.tsx';
import { createKvRepository } from './repositories/kv-repository.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('linktree');

const app = new Hono();

app.use('/links', requireAdmin);
app.use('/links/*', requireAdmin);
app.use('/reorder', requireAdmin);
app.use('/settings', requireAdmin);

interface LinktreeLink {
  id: string;
  title: string;
  url: string;
  icon?: string;
  description?: string;
  enabled: boolean;
  order: number;
  clicks: number;
  createdAt: string;
  updatedAt: string;
}

interface LinktreeSettings {
  title: string;
  bio: string;
  avatarUrl?: string;
  theme: 'navy' | 'gold' | 'light' | 'dark';
  showBranding: boolean;
  socialProfiles?: Record<string, string>;
}

const DEFAULT_SETTINGS: LinktreeSettings = {
  title: 'Navigate Wealth',
  bio: 'Independent Financial Advice | FSCA Regulated | FSP 54606',
  theme: 'navy',
  showBranding: true,
  socialProfiles: {},
};

const KV_LINKS = 'linktree:links';
const KV_SETTINGS = 'linktree:settings';

/**
 * How often each link was followed. Not kept in the list: anybody who opens the
 * public page writes here, and a visitor who wrote the whole list back could undo
 * what an admin saved at the same moment. A link's own `clicks` holds what was
 * counted before these records existed.
 */
const clickCounts = createKvRepository<{ count: number }>('linktree:clicks:');

function generateId(): string {
  return `lnk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeLink(link: LinktreeLink): LinktreeLink {
  return {
    ...link,
    url: normalizeNavigateWealthUrl(link.url),
  };
}

function normalizeSettings(settings: LinktreeSettings): LinktreeSettings {
  const socialProfiles: Record<string, string> = {};

  for (const [key, value] of Object.entries(settings.socialProfiles || {})) {
    const address = typeof value === 'string' ? toLink(value) : '';
    if (address) socialProfiles[key] = normalizeNavigateWealthUrl(address);
  }

  return {
    ...settings,
    socialProfiles,
  };
}

async function getLinks(): Promise<LinktreeLink[]> {
  const raw = await kv.get(KV_LINKS);
  if (!raw) return [];

  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) ? parsed.map(normalizeLink) : [];
  } catch {
    return [];
  }
}

async function saveLinks(links: LinktreeLink[]): Promise<void> {
  await kv.set(KV_LINKS, links.map(normalizeLink));
}

/** The links as an admin sees them. Never store these: the clicks would count twice. */
async function withClicks(links: LinktreeLink[]): Promise<LinktreeLink[]> {
  const counts = await clickCounts.getMany(links.map((link) => link.id));
  return links.map((link, index) => ({
    ...link,
    clicks: (link.clicks ?? 0) + (counts[index]?.count ?? 0),
  }));
}

async function getSettings(): Promise<LinktreeSettings> {
  const raw = await kv.get(KV_SETTINGS);
  if (!raw) return DEFAULT_SETTINGS;

  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return normalizeSettings({ ...DEFAULT_SETTINGS, ...parsed });
  } catch {
    return DEFAULT_SETTINGS;
  }
}

async function saveSettings(settings: LinktreeSettings): Promise<void> {
  await kv.set(KV_SETTINGS, normalizeSettings(settings));
}

/**
 * What an edit may change, and nothing else. An empty description or icon takes
 * the old one away.
 */
function changedFields(body: Record<string, unknown>): Partial<LinktreeLink> {
  const changes: Partial<LinktreeLink> = {};
  if (typeof body.title === 'string') changes.title = body.title.trim();
  if (typeof body.url === 'string') changes.url = toLink(body.url);
  if (typeof body.icon === 'string') changes.icon = body.icon.trim() || undefined;
  if (typeof body.description === 'string') {
    changes.description = body.description.trim() || undefined;
  }
  if (typeof body.enabled === 'boolean') changes.enabled = body.enabled;
  return changes;
}

app.get('/public', async (c) => {
  try {
    const [links, settings] = await Promise.all([getLinks(), getSettings()]);
    // What the page shows, and no more: how often a link is followed is the firm's to know.
    const enabledLinks = links
      .filter((link) => link.enabled)
      .sort((a, b) => a.order - b.order)
      .map(({ clicks: _clicks, createdAt: _createdAt, updatedAt: _updatedAt, ...shown }) => shown);
    return c.json({ success: true, data: { links: enabledLinks, settings } });
  } catch (error: unknown) {
    log.error('Error fetching public data', error);
    return c.json({ success: false, error: 'Failed to load links' }, 500);
  }
});

app.get('/links', async (c) => {
  try {
    const links = await withClicks(await getLinks());
    return c.json({ success: true, data: links.sort((a, b) => a.order - b.order) });
  } catch (error: unknown) {
    log.error('Error fetching links', error);
    return c.json({ success: false, error: 'Failed to load links' }, 500);
  }
});

app.post('/links', async (c) => {
  try {
    const body = await c.req.json();
    const { title, icon, description, enabled = true } = body;
    const url = toLink(String(body.url ?? ''));

    if (!title?.trim() || !url) {
      return c.json({ success: false, error: 'Title and URL are required' }, 400);
    }

    const links = await getLinks();
    const maxOrder = links.reduce((max, link) => Math.max(max, link.order), -1);

    const newLink: LinktreeLink = normalizeLink({
      id: generateId(),
      title: title.trim(),
      url,
      icon: icon?.trim() || undefined,
      description: description?.trim() || undefined,
      enabled,
      order: maxOrder + 1,
      clicks: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    links.push(newLink);
    await saveLinks(links);

    return c.json({ success: true, data: newLink });
  } catch (error: unknown) {
    log.error('Error creating link', error);
    return c.json({ success: false, error: 'Failed to create link' }, 500);
  }
});

app.put('/links/:id', async (c) => {
  try {
    const { id } = c.req.param();
    const body = await c.req.json();
    const links = await getLinks();
    const index = links.findIndex((link) => link.id === id);

    if (index === -1) {
      return c.json({ success: false, error: 'Link not found' }, 404);
    }

    const changes = changedFields(body);
    if (changes.title === '' || changes.url === '') {
      return c.json({ success: false, error: 'Title and URL are required' }, 400);
    }

    links[index] = normalizeLink({
      ...links[index],
      ...changes,
      updatedAt: new Date().toISOString(),
    });
    await saveLinks(links);

    const [updated] = await withClicks([links[index]]);
    return c.json({ success: true, data: updated });
  } catch (error: unknown) {
    log.error('Error updating link', error);
    return c.json({ success: false, error: 'Failed to update link' }, 500);
  }
});

app.delete('/links/:id', async (c) => {
  try {
    const { id } = c.req.param();
    const links = await getLinks();
    const filtered = links.filter((link) => link.id !== id);

    if (filtered.length === links.length) {
      return c.json({ success: false, error: 'Link not found' }, 404);
    }

    await saveLinks(filtered);
    await clickCounts.remove(id);
    return c.json({ success: true });
  } catch (error: unknown) {
    log.error('Error deleting link', error);
    return c.json({ success: false, error: 'Failed to delete link' }, 500);
  }
});

app.put('/reorder', async (c) => {
  try {
    const { orderedIds } = await c.req.json();
    if (!Array.isArray(orderedIds)) {
      return c.json({ success: false, error: 'orderedIds must be an array' }, 400);
    }

    const links = await getLinks();
    const reordered = orderedIds
      .map((id: string, index: number) => {
        const link = links.find((candidate) => candidate.id === id);
        if (!link) return null;
        return { ...link, order: index, updatedAt: new Date().toISOString() };
      })
      .filter(Boolean) as LinktreeLink[];

    const orderedSet = new Set(orderedIds);
    const remaining = links
      .filter((link) => !orderedSet.has(link.id))
      .map((link, index) => ({ ...link, order: reordered.length + index }));

    await saveLinks([...reordered, ...remaining]);
    return c.json({ success: true });
  } catch (error: unknown) {
    log.error('Error reordering links', error);
    return c.json({ success: false, error: 'Failed to reorder links' }, 500);
  }
});

app.get('/settings', async (c) => {
  try {
    const settings = await getSettings();
    return c.json({ success: true, data: settings });
  } catch (error: unknown) {
    log.error('Error fetching settings', error);
    return c.json({ success: false, error: 'Failed to load settings' }, 500);
  }
});

app.put('/settings', async (c) => {
  try {
    const body = await c.req.json();
    const current = await getSettings();
    const updated = normalizeSettings({ ...current, ...body });
    await saveSettings(updated);
    return c.json({ success: true, data: updated });
  } catch (error: unknown) {
    log.error('Error updating settings', error);
    return c.json({ success: false, error: 'Failed to update settings' }, 500);
  }
});

app.post('/click/:id', async (c) => {
  try {
    const { id } = c.req.param();
    const links = await getLinks();
    if (links.some((link) => link.id === id)) {
      const before = await clickCounts.get(id);
      await clickCounts.put(id, { count: (before?.count ?? 0) + 1 });
    }
    return c.json({ success: true });
  } catch {
    return c.json({ success: true });
  }
});

export default app;
