// @vitest-environment node
/**
 * Article categories and content types: what a reader is given, what an admin
 * may change, and that the admin screen's own API client reaches these routes.
 * The store and the sign-in check are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Context, Next } from 'hono';
import { kvStore } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', () => ({
  requireAdmin: (c: Context, next: Next) =>
    c.req.header('Authorization') === 'Bearer admin-session'
      ? next()
      : c.json({ error: 'Unauthorized' }, 401),
}));
vi.mock('../../../../utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'admin-session' } } }) },
  }),
}));

import * as kv from '../kv_store.tsx';
import routes from '../publications-taxonomy-routes.ts';
import {
  CategoriesAPI,
  ContentTypesAPI,
} from '../../../../components/admin/modules/publications/api/taxonomy';

type Json = Record<string, unknown>;
const send = (method: string, path: string, body?: unknown, admin = true) =>
  routes.request(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(admin ? { Authorization: 'Bearer admin-session' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const read = async (path: string) =>
  ((await (await send('GET', path, undefined, false)).json()) as Json).data;

const tax = { id: 'tax', name: 'Tax', slug: 'tax', sort_order: 2, is_active: true };
const cover = {
  id: 'cover',
  name: 'Life cover',
  slug: 'life-cover',
  sort_order: 1,
  is_active: true,
};

beforeEach(() => {
  kvStore.clear();
  for (const [prefix, rows] of [
    ['article_category:', [tax, cover]],
    ['article_type:', [tax, cover]],
  ] as const) {
    for (const row of rows) kvStore.set(`${prefix}${row.id}`, row);
  }
  kvStore.set('article:1', { id: '1', status: 'published', category_id: 'tax' });
  kvStore.set('article:2', { id: '2', status: 'draft', category_id: 'tax' });
});
afterEach(() => vi.unstubAllGlobals());

it('gives a reader the categories in order, counting only published articles', async () => {
  expect(await read('/categories')).toEqual([
    { ...cover, article_count: 0 },
    { ...tax, article_count: 1 },
  ]);
  expect(await read('/categories/tax')).toEqual(tax);
  expect(await read('/types')).toEqual(expect.arrayContaining([tax, cover]));
  expect(await read('/types/cover')).toEqual(cover);
});

describe('from the admin screen', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
      routes.request(String(url).split('/publications')[1], init),
    );
  });

  it('keeps the order the admin dragged them into', async () => {
    const places = [
      { id: 'tax', sort_order: 0 },
      { id: 'cover', sort_order: 1 },
    ];
    await CategoriesAPI.reorderCategories(places);
    await ContentTypesAPI.reorderTypes(places);
    expect((await CategoriesAPI.getCategories()).map((category) => category.id)).toEqual([
      'tax',
      'cover',
    ]);
    const types = await ContentTypesAPI.getTypes();
    expect(types.map(({ id, sort_order }) => ({ id, sort_order }))).toEqual(
      expect.arrayContaining(places),
    );
  });

  it('says so when the new order could not be saved', async () => {
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('store offline'));
    await expect(CategoriesAPI.reorderCategories([{ id: 'tax', sort_order: 0 }])).rejects.toThrow(
      'Failed to update category',
    );
  });

  it('adds, renames, hides and removes one', async () => {
    const created = await CategoriesAPI.createCategory({ name: 'Estate Planning' });
    expect(created).toMatchObject({ slug: 'estate-planning', sort_order: 0, is_active: true });
    const renamed = await CategoriesAPI.updateCategory({ id: created.id, name: 'Wills & Trusts' });
    expect(renamed).toMatchObject({ id: created.id, name: 'Wills & Trusts' });
    expect(renamed.slug).not.toBe('estate-planning');
    await CategoriesAPI.updateCategory({ id: created.id, is_active: false });
    expect(await CategoriesAPI.getCategory(created.id)).toMatchObject({
      name: 'Wills & Trusts',
      slug: renamed.slug,
      is_active: false,
    });
    await CategoriesAPI.deleteCategory(created.id);
    await expect(CategoriesAPI.getCategory(created.id)).rejects.toThrow('Category not found');
  });

  it('keeps the slug that was typed for it', async () => {
    const typed = await CategoriesAPI.createCategory({ name: 'Estate Planning', slug: 'Wills' });
    expect(typed.slug).toBe('wills');
    const { id } = typed;
    const renamed = await CategoriesAPI.updateCategory({ id, name: 'Your estate', slug: 'wills' });
    expect(renamed).toMatchObject({ name: 'Your estate', slug: 'wills' });
  });

  it('does the same for content types', async () => {
    const created = await ContentTypesAPI.createType({ name: 'Market Note' });
    expect(created).toMatchObject({ slug: 'market-note', is_active: true });
    const renamed = await ContentTypesAPI.updateType({ id: created.id, name: 'Client Note' });
    expect(renamed).toMatchObject({ id: created.id, slug: 'client-note' });
    await ContentTypesAPI.deleteType(created.id);
    await expect(ContentTypesAPI.getType(created.id)).rejects.toThrow('Type not found');
  });
});

describe.each(['/categories', '/types'])('%s', (list) => {
  it.each([
    ['POST', list],
    ['PUT', `${list}/tax`],
    ['DELETE', `${list}/tax`],
  ])('takes %s from an admin only', async (method, path) => {
    const before = [...kvStore];
    const res = await send(method, path, { name: 'Changed' }, false);
    expect(res.status).toBe(401);
    expect([...kvStore]).toEqual(before);
  });

  it('needs a name, and answers 404 for one that is not there', async () => {
    expect((await send('POST', list, { description: 'No name' })).status).toBe(400);
    expect((await send('GET', `${list}/gone`)).status).toBe(404);
    expect((await send('PUT', `${list}/gone`, { name: 'Back' })).status).toBe(404);
  });

  it('keeps one that an article still uses, a draft included', async () => {
    const field = list === '/categories' ? 'category_id' : 'type_id';
    kvStore.set('article:3', { id: '3', status: 'draft', [field]: 'cover' });
    const refuse = async () => {
      const res = await send('DELETE', `${list}/cover`);
      expect(res.status).toBe(409);
      return ((await res.json()) as Json).error;
    };
    expect(await refuse()).toMatch(/^1 article is .+ Give it another .+ inactive\.$/);
    kvStore.set('article:4', { id: '4', status: 'published', [field]: 'cover' });
    expect(await refuse()).toMatch(/^2 articles are .+ Give them another .+ inactive\.$/);
    expect(await read(`${list}/cover`)).toEqual(cover);

    for (const id of ['3', '4']) kvStore.set(`article:${id}`, { id, [field]: 'another' });
    expect((await send('DELETE', `${list}/cover`)).status).toBe(200);
    expect((await send('DELETE', `${list}/cover`)).status).toBe(404);
  });

  it('never lets an edit move one onto another', async () => {
    const res = await send('PUT', `${list}/tax`, { id: 'cover', description: 'Tax matters' });
    expect(((await res.json()) as Json).data).toMatchObject({ id: 'tax', slug: 'tax' });
    expect(await read(`${list}/cover`)).toEqual(cover);
  });

  it.each([
    ['GET', list, kv.getByPrefix],
    ['GET', `${list}/tax`, kv.get],
    ['POST', list, kv.set],
    ['PUT', `${list}/tax`, kv.set],
    ['DELETE', `${list}/cover`, kv.del],
  ] as const)(
    'reports a store failure on %s %s, not an empty list or a success',
    async (method, path, step) => {
      vi.mocked(step).mockRejectedValueOnce(new Error('store offline'));
      const res = await send(
        method,
        path,
        method === 'POST' || method === 'PUT' ? { name: 'New' } : undefined,
      );
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ success: false, error: expect.stringMatching(/^Failed/) });
    },
  );
});
