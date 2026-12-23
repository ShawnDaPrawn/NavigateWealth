/** Lists past 50 rows, and what a group counts and allows. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => new Map<string, unknown>());
vi.hoisted(() => {
  (globalThis as unknown as { Deno: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  set: vi.fn(async (key: string, value: unknown) => void store.set(key, value)),
  del: vi.fn(async (key: string) => void store.delete(key)),
  getByPrefix: vi.fn(async (prefix: string) =>
    [...store].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value),
  ),
}));

import * as repo from '../communication-repo.ts';
import { deleteGroup } from '../communication-groups.ts';
import { recalculateGroupMembership } from '../group-matcher.ts';

beforeEach(() => store.clear());

describe('communication lists', () => {
  it('returns every campaign and group, however many there are', async () => {
    for (let n = 0; n < 60; n++) {
      const row = { id: `r${n}`, createdAt: new Date(n * 1000).toISOString() };
      store.set(`communication:campaigns:r${n}`, row);
      store.set(`communication:groups:r${n}`, row);
    }
    expect(await repo.getAllCampaigns()).toHaveLength(60);
    expect(await repo.getAllGroups()).toHaveLength(60);
    expect((await repo.getGroups({ limit: 10 })).data).toHaveLength(10);
  });

  it('counts the outside contacts of a group with rules', () => {
    const group = {
      id: 'g',
      name: 'g',
      filterConfig: { genderFilters: ['nobody'] },
      externalContacts: [{ email: 'a@x.com' }, { email: 'b@x.com' }],
    };
    expect(recalculateGroupMembership([group], [])[0].clientCount).toBe(2);
  });

  it('refuses to delete the newsletter group', async () => {
    store.set('communication:groups:sys_newsletter_contacts', { id: 'sys_newsletter_contacts' });
    await expect(deleteGroup('sys_newsletter_contacts')).rejects.toThrow('cannot be deleted');
    expect(store.size).toBe(1);
  });
});
