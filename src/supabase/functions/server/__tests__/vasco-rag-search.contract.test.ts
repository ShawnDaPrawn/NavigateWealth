/** How the library is searched: every source, in few reads. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../client-portal-service.ts', () => ({ getPortfolioSummary: vi.fn() }));
vi.mock('../client-management-service.ts', () => ({ ClientsService: class {} }));
import { kvStore } from './helpers/contract-harness.ts';
import { mget } from '../kv_store.tsx';

vi.stubGlobal('Deno', { env: { get: () => 'test' } });
vi.stubGlobal(
  'fetch',
  vi.fn(async () => Response.json({ data: [{ index: 0, embedding: [1, 0] }] })),
);
const { retrieveContext } = await import('../vasco-rag-service.ts');
const { articlesNamedIn } = await import('../vasco-surfaces.ts');

/** An indexed article whose passages are this close to the question, 0 to 1. */
function article(id: string, closeness: number[], indexed: Record<string, string> = {}) {
  const source = { sourceType: 'article', articleId: id, articleTitle: id, articleSlug: id };
  const chunkCount = closeness.length;
  kvStore.set(`vasco:src:${id}`, { ...source, sourceId: id, chunkCount, ...indexed });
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

it('reads the vectors once for all the searches of one answer, and again after an edit', async () => {
  const vectorReads = () =>
    vi.mocked(mget).mock.calls.filter(([keys]) => keys[0].startsWith('vasco:emb:')).length;
  const titles = async () => (await retrieveContext('limit?')).map((found) => found.text);

  article('limits', [0.9], { contentHash: 'h1', indexedAt: '2026-12-01T08:00:00.000Z' });
  article('half', [0.7, 0.6], { contentHash: 'h1', indexedAt: '2026-12-01T08:00:00.000Z' });
  kvStore.delete('vasco:emb:half:1');
  expect(await titles()).toEqual(['0.9', '0.7']);
  expect(vectorReads()).toBe(1);

  // Only the source that was not complete is read again.
  article('half', [0.7, 0.6], { contentHash: 'h1', indexedAt: '2026-12-01T08:00:00.000Z' });
  expect(await titles()).toEqual(['0.9', '0.7', '0.6']);
  expect(vi.mocked(mget).mock.calls.at(-2)![0]).toEqual(['vasco:emb:half:0', 'vasco:emb:half:1']);
  expect(await titles()).toEqual(['0.9', '0.7', '0.6']);
  expect(vectorReads()).toBe(2);

  article('limits', [0.5], { contentHash: 'h2', indexedAt: '2026-12-02T08:00:00.000Z' });
  expect(await titles()).toEqual(['0.7', '0.6', '0.5']);
  expect(vectorReads()).toBe(3);
});

it('links an indexed article that an answer names', async () => {
  article('limits', [0.9], { title: 'Understanding TFSA limits', slug: 'tfsa-limits' });
  article('scams', [0.9], { title: 'Holiday scams', slug: 'scams' });

  expect(await articlesNamedIn('Read “Understanding TFSA limits”.')).toEqual([
    {
      title: 'Understanding TFSA limits',
      slug: 'tfsa-limits',
      url: '/resources/article/tfsa-limits',
    },
  ]);
});
