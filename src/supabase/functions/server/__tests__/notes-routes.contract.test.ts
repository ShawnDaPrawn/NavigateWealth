// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'ADMIN_REQUIRED',
  ),
}));
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));

const app = (await import('../notes-routes.ts')).default;
const headers = { Authorization: 'Bearer test', 'Content-Type': 'application/json' };
const original = {
  id: 'n1',
  content: 'Original',
  summary: 'Previous summary',
  updatedAt: '2026-11-01T00:00:00Z',
};
const summarise = () => app.request('/n1/summarise', { method: 'POST', headers });
const fetchMock = vi.fn();

beforeEach(() => {
  kvStore.clear();
  kvStore.set('note:n1', { ...original });
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  vi.stubGlobal('fetch', fetchMock.mockReset());
});
afterEach(() => vi.unstubAllGlobals());

describe('saving adviser notes', () => {
  it('clears a stale summary when the body changes but keeps it on a metadata edit', async () => {
    for (const [update, summary] of [
      [{ color: 'blue' }, original.summary],
      [{ content: 'New' }, null],
    ] as const) {
      const res = await app.request('/n1', {
        method: 'PUT',
        headers,
        body: JSON.stringify(update),
      });
      expect(res.status).toBe(200);
      expect(kvStore.get('note:n1')).toMatchObject({ ...update, summary });
    }
  });

  it('does not recreate a note deleted after a save read it', async () => {
    vi.spyOn(kvStore, 'get').mockImplementationOnce(() => {
      kvStore.delete('note:n1');
      return original;
    });
    const res = await app.request('/n1', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ content: 'Late save', clientId: 'new' }),
    });
    expect(res.status).toBe(409);
    expect(kvStore.size).toBe(0);
  });

  it('persists a summary against the version that was read', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ choices: [{ message: { content: 'Current summary' } }] }),
    );
    expect((await summarise()).status).toBe(200);
    expect(kvStore.get('note:n1')).toMatchObject({
      summary: 'Current summary',
      content: 'Original',
    });
  });

  it.each(['edited', 'deleted'])(
    'does not overwrite a note %s during summarisation',
    async (change) => {
      const latest =
        change === 'edited'
          ? { ...original, content: 'Later', updatedAt: '2026-11-02T00:00:00Z' }
          : undefined;
      fetchMock.mockImplementation(async () => {
        if (latest) kvStore.set('note:n1', latest);
        else kvStore.delete('note:n1');
        return Response.json({ choices: [{ message: { content: 'Too late' } }] });
      });
      expect((await summarise()).status).toBe(409);
      expect(kvStore.get('note:n1')).toEqual(latest);
    },
  );
});
