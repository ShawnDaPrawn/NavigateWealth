import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { createEntry, deleteEntry, getEntry, getStats, updateEntry } from '../kb-service.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

beforeEach(() => {
  kvStore.clear();
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

it('counts only indexed records by status and type and lists nonempty categories once', async () => {
  const base = {
    title: 'Review',
    type: 'article',
    agentScope: 'all',
    priority: 0,
    content: 'Sample',
  } as const;
  const add = (category: string, status?: 'active' | 'archived') =>
    createEntry({ ...base, tags: [], category, status }, 'admin');
  const draft = await add('Tax');
  expect(draft).toMatchObject({ priority: 0, status: 'draft' });
  await add('Tax', 'active');
  await add('Estate', 'archived');
  await add('', 'active');
  expect(await getStats()).toMatchObject({
    total: 4,
    draft: 1,
    active: 2,
    archived: 1,
    byType: { article: 4, link: 0 },
    categories: ['Estate', 'Tax'],
  });
  expect(await deleteEntry(draft.id)).toBe(true);
  expect(await getEntry(draft.id)).toBeNull();
  expect(kvStore.get('ai:kb:index')).toMatchObject({
    entryIds: expect.not.arrayContaining([draft.id]),
  });
  expect(await deleteEntry(draft.id)).toBe(false);
  expect(await updateEntry(draft.id, { status: 'active' })).toBeNull();
  expect(await getStats()).toMatchObject({ total: 3, draft: 0, active: 2 });
});
