/** How the library is searched: every source, in few reads. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
import { kvStore } from './helpers/contract-harness.ts';
import { mget } from '../kv_store.tsx';

vi.stubGlobal('Deno', { env: { get: () => 'test' } });
vi.stubGlobal(
  'fetch',
  vi.fn(async () => Response.json({ data: [{ index: 0, embedding: [1, 0] }] })),
);
const { retrieveContext } = await import('../vasco-rag-service.ts');

/** An indexed article whose passages are this close to the question, 0 to 1. */
function article(id: string, closeness: number[]) {
  const source = { sourceType: 'article', articleId: id, articleTitle: id, articleSlug: id };
  kvStore.set(`vasco:src:${id}`, { ...source, sourceId: id, chunkCount: closeness.length });
  closeness.forEach((near, chunkIndex) => {
    const embedding = [near, Math.sqrt(1 - near * near)];
    kvStore.set(`vasco:emb:${id}:${chunkIndex}`, { ...source, chunkIndex, embedding });
    kvStore.set(`vasco:chunk:${id}:${chunkIndex}`, { ...source, chunkIndex, text: `${near}` });
  });
}

beforeEach(() => {
  kvStore.clear();
  vi.mocked(mget).mockClear();
});

it('finds the closest passages among many articles without a request for each', async () => {
  for (let i = 0; i < 400; i++) article(`a${i}`, [0.1, 0.2]);
  article('first', [0.2, 0.9]);
  article('second', [0.8]);
  kvStore.delete('vasco:emb:a7:0');

  const found = await retrieveContext('what is the limit?');
  expect(found.map(({ articleTitle, text }) => [articleTitle, text])).toEqual([
    ['first', '0.9'],
    ['second', '0.8'],
  ]);
  const reads = vi.mocked(mget).mock.calls.filter(([keys]) => keys[0].startsWith('vasco:emb:'));
  expect(reads.length).toBeLessThan(10);
  expect(Math.max(...reads.map(([keys]) => keys.length))).toBeLessThanOrEqual(100);
});
