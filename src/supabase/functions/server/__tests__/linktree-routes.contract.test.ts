import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import app from '../linktree-routes.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin', 'super_admin', 'super-admin'],
    'ADMIN_REQUIRED',
  ),
}));

const linksKey = 'linktree:links';
const settingsKey = 'linktree:settings';
const link = {
  id: 'news',
  title: 'Newsletter',
  url: 'https://example.test/news',
  enabled: true,
  clicks: 7,
  order: 5,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-02',
};
const hidden = { ...link, id: 'draft', title: 'Draft', order: 1, enabled: false };
const legacyUrl = 'navigatewealth.co.za/contact/?via=bio#team';
const contact = { ...link, id: 'contact', title: 'Contact', order: 2, url: legacyUrl };
const canonical = 'https://www.navigatewealth.co/contact?via=bio#team';
const publicPage = () => request(app, '/public', { auth: false });
const click = (id: string) => request(app, '/click/' + id, { method: 'POST', auth: false });

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
});

describe('Linktree administration', () => {
  const routes = [
    ['GET', '/links', undefined, 'load links'],
    ['POST', '/links', { title: 'New', url: link.url }, 'create link'],
    ['PUT', '/links/news', { title: 'Edit' }, 'update link'],
    ['DELETE', '/links/news', undefined, 'delete link'],
    ['PUT', '/reorder', { orderedIds: ['news'] }, 'reorder links'],
    ['GET', '/settings', undefined, 'load settings'],
    ['PUT', '/settings', { theme: 'light' }, 'update settings'],
  ] as const;

  it.each(routes)('gates %s %s before accessing storage', async (method, path, body) => {
    expect((await request(app, path, { method, body, auth: false })).status).toBe(401);
    expect((await request(app, path, { method, body, as: 'client' })).status).toBe(403);
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.set).not.toHaveBeenCalled();
  });

  it.each(routes)(
    '%s %s reports storage failure without leaking internal details',
    async (method, path, body, action) => {
      kvStore.set(linksKey, [link]);
      const operation = method === 'GET' ? kv.get : kv.set;
      vi.mocked(operation).mockRejectedValueOnce(new Error('Private database detail'));
      const res = await request(app, path, { method, body });
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ success: false, error: 'Failed to ' + action });
      expect(kvStore.get(linksKey)).toEqual([link]);
      expect(kvStore.has(settingsKey)).toBe(false);
    },
  );

  it('appends a trimmed link after the highest order, preserving an explicit hidden state', async () => {
    kvStore.set(linksKey, [link, hidden]);
    const body = {
      title: '  Contact us  ',
      url: ' ' + contact.url + ' ',
      icon: ' Phone ',
      description: ' Call ',
      enabled: false,
    };
    const res = await request(app, '/links', { method: 'POST', body });
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: unknown };
    expect(data).toMatchObject({
      id: expect.stringMatching(/^lnk_/),
      title: 'Contact us',
      url: canonical,
      icon: 'Phone',
      description: 'Call',
      enabled: false,
      order: 6,
      clicks: 0,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    expect(kvStore.get(linksKey)).toEqual([link, hidden, data]);
  });

  it('starts an empty list with an enabled link and omits blank metadata', async () => {
    const body = { title: 'Email', url: 'mailto:hello@example.test', icon: ' ', description: ' ' };
    const res = await request(app, '/links', { method: 'POST', body });
    expect(await res.json()).toMatchObject({
      success: true,
      data: { title: 'Email', url: body.url, order: 0, enabled: true },
    });
    const [created] = kvStore.get(linksKey) as object[];
    expect(created).not.toHaveProperty('icon');
    expect(created).not.toHaveProperty('description');
  });

  it.each([
    ['POST', '/links', { title: ' ', url: link.url }, 400],
    ['POST', '/links', { title: 'New', url: '  ' }, 400],
    ['PUT', '/reorder', { orderedIds: 'news' }, 400],
    ['PUT', '/links/missing', { title: 'New' }, 404],
    ['DELETE', '/links/missing', undefined, 404],
  ] as const)(
    'rejects invalid %s %s (case %#) without changing links',
    async (method, path, body, status) => {
      kvStore.set(linksKey, [link]);
      const res = await request(app, path, { method, body });
      expect(res.status).toBe(status);
      expect(await res.json()).toMatchObject({ success: false, error: expect.any(String) });
      expect(kv.set).not.toHaveBeenCalled();
    },
  );

  it('keeps the path id on update and removes only the selected link', async () => {
    kvStore.set(linksKey, [link, hidden]);
    const body = { id: 'draft', url: contact.url, title: 'Get in touch' };
    const res = await request(app, '/links/news', { method: 'PUT', body });
    expect(await res.json()).toMatchObject({
      success: true,
      data: { id: link.id, title: body.title, url: canonical, clicks: 7 },
    });
    const page = await publicPage();
    expect(await page.json()).toMatchObject({ data: { links: [{ id: link.id, url: canonical }] } });
    const removed = await request(app, '/links/news', { method: 'DELETE' });
    expect(await removed.json()).toEqual({ success: true });
    expect(kvStore.get(linksKey)).toEqual([hidden]);
  });

  it('takes a description away when it is emptied, and changes nothing that was not sent', async () => {
    kvStore.set(linksKey, [{ ...link, description: 'Every month', icon: 'Mail' }]);
    const res = await request(app, '/links/news', { method: 'PUT', body: { description: '  ' } });
    expect(res.status).toBe(200);
    expect(kvStore.get(linksKey)).toEqual([
      { ...link, icon: 'Mail', updatedAt: expect.any(String) },
    ]);
  });

  it('lets an edit change only the fields of the form', async () => {
    kvStore.set(linksKey, [link]);
    const body = { enabled: false, clicks: 9000, order: 99, createdAt: 'x', extra: 'y', title: 5 };
    await request(app, '/links/news', { method: 'PUT', body });
    expect(kvStore.get(linksKey)).toEqual([
      { ...link, enabled: false, updatedAt: expect.any(String) },
    ]);
    const empty = await request(app, '/links/news', { method: 'PUT', body: { url: ' ' } });
    expect(empty.status).toBe(400);
  });

  it('reorders selected links and retains omitted links while ignoring unknown ids', async () => {
    kvStore.set(linksKey, [link, hidden, contact]);
    const res = await request(app, '/reorder', {
      method: 'PUT',
      body: { orderedIds: ['contact', 'news', 'old'] },
    });
    expect(await res.json()).toEqual({ success: true });
    expect(kvStore.get(linksKey)).toMatchObject([
      { id: 'contact', order: 0 },
      { id: 'news', order: 1 },
      { id: 'draft', order: 2 },
    ]);
  });
});

describe('public links and settings', () => {
  it('sorts legacy records for both audiences but shows disabled links only to administrators', async () => {
    kvStore.set(linksKey, JSON.stringify([link, hidden, contact]));
    const normalised = { ...contact, url: canonical };
    const shown = ({ clicks: _, createdAt: _c, updatedAt: _u, ...rest }: typeof link) => rest;
    const res = await publicPage();
    const page = (await res.json()) as { data: { links: unknown } };
    expect(page.data.links).toEqual([shown(normalised), shown(link)]);
    const admin = await request(app, '/links');
    expect(await admin.json()).toEqual({ success: true, data: [hidden, normalised, link] });
    expect(kv.set).not.toHaveBeenCalled();
  });

  it.each([undefined, '{broken', '{"wrong":"shape"}'])(
    'falls back to the default page for absent or unusable records %#',
    async (raw) => {
      if (raw) {
        kvStore.set(linksKey, raw);
        kvStore.set(settingsKey, '{broken');
      }
      const settings = {
        title: 'Navigate Wealth',
        theme: 'navy',
        showBranding: true,
        socialProfiles: {},
      };
      const page = await publicPage();
      expect(await page.json()).toMatchObject({ success: true, data: { links: [], settings } });
      expect(kv.set).not.toHaveBeenCalled();
    },
  );

  it('merges legacy page settings, canonicalises profile URLs and drops blank or invalid entries', async () => {
    const profile = { title: 'Advice desk', theme: 'gold' };
    kvStore.set(settingsKey, JSON.stringify({ ...profile, socialProfiles: null }));
    const previous = await request(app, '/settings');
    expect(await previous.json()).toMatchObject({ data: { ...profile, socialProfiles: {} } });
    const socialProfiles = { site: contact.url, news: link.url, empty: ' ', inactive: false };
    const res = await request(app, '/settings', {
      method: 'PUT',
      body: { socialProfiles, showBranding: false },
    });
    const settings = {
      ...profile,
      showBranding: false,
      socialProfiles: { site: canonical, news: link.url },
    };
    expect(await res.json()).toMatchObject({ success: true, data: settings });
    expect(kvStore.get(settingsKey)).toMatchObject(settings);
    expect(await (await publicPage()).json()).toMatchObject({ data: { settings } });
  });

  it('makes a link of an address that was typed the short way, and none of a script', async () => {
    const socialProfiles = {
      linkedin: 'linkedin.com/company/x',
      email: 'a@x.test',
      bad: 'javascript:1',
    };
    const res = await request(app, '/settings', { method: 'PUT', body: { socialProfiles } });
    expect((await res.json()).data.socialProfiles).toEqual({
      linkedin: 'https://linkedin.com/company/x',
      email: 'mailto:a@x.test',
    });
    const add = (url: string) =>
      request(app, '/links', { method: 'POST', body: { title: 'Guide', url } });
    expect((await (await add('x.test/guide')).json()).data.url).toBe('https://x.test/guide');
    expect((await add('javascript:alert(1)')).status).toBe(400);
  });

  it('counts only the requested link and acknowledges unknown clicks without a write', async () => {
    kvStore.set(linksKey, [link, hidden]);
    expect(await (await click('news')).json()).toEqual({ success: true });
    expect(await (await click('missing')).json()).toEqual({ success: true });
    expect(kv.set).toHaveBeenCalledOnce();
    await click('news');
    const { data } = await (await request(app, '/links')).json();
    expect(data).toEqual([hidden, { ...link, clicks: 9 }]);
    // The counts are added when the list is read, not stored in it a second time.
    await request(app, '/links/news', { method: 'PUT', body: { title: 'Letters' } });
    expect(kvStore.get(linksKey)).toMatchObject([{ title: 'Letters', clicks: 7 }, hidden]);
    await request(app, '/links/news', { method: 'DELETE' });
    expect([...kvStore.keys()]).toEqual([linksKey]);
  });

  it('keeps what an admin saves while a visitor follows a link', async () => {
    kvStore.set(linksKey, [link]);
    vi.mocked(kv.get).mockImplementationOnce(async (key: string) => {
      const before = kvStore.get(key);
      const added = { title: 'Book a call', url: 'https://example.test/book' };
      await request(app, '/links', { method: 'POST', body: added });
      return before;
    });
    await click('news');
    expect(kvStore.get(linksKey)).toMatchObject([{ id: 'news' }, { title: 'Book a call' }]);
  });

  it('reports a page outage but keeps click tracking best effort', async () => {
    kvStore.set(linksKey, [link]);
    vi.mocked(kv.get).mockRejectedValueOnce(new Error('Unavailable'));
    const res = await publicPage();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Failed to load links' });
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('Unavailable'));
    expect(await (await click('news')).json()).toEqual({ success: true });
    expect(kvStore.get(linksKey)).toEqual([link]);
  });
});
