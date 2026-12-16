/**
 * DELETE /estate-docs/:clientId/:docId — a client's estate document (a scanned
 * will, a trust deed, a power of attorney) goes only once its file is gone.
 *
 * The route used to drop the record when Storage refused to remove the file,
 * so the document stayed in the bucket with nothing pointing at it while the
 * user was told it was deleted. The real `authenticateUser` and client-access
 * policy run; Storage and the adviser lookup are the FNA harness stubs.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('jsr:@supabase/supabase-js@2.49.8', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeFnaSupabaseMock(),
);
vi.mock('../fna-intake-adviser-resolver.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAdviserResolverMock(),
);
vi.mock('../auth-mw.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAuthMwMockForFna(),
);

import { kvStore } from './helpers/contract-harness.ts';
import { resetFnaHarness, seedFnaUser, fnaStorageErrors } from './helpers/fna-routes-harness.ts';

const app = (await import('../estate-planning-fna-docs-routes.ts')).default;

const CLIENT = '11111111-2222-4333-8444-555555555555';
const DOC_KEY = `estate_doc:${CLIENT}:edoc-1`;

const remove = () =>
  app.request(`/estate-docs/${CLIENT}/edoc-1`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer admin' },
  });

beforeEach(() => {
  kvStore.clear();
  resetFnaHarness();
  seedFnaUser('admin', { id: 'admin-1', email: 'admin@navigatewealth.co', role: 'admin' });
  kvStore.set(DOC_KEY, {
    id: 'edoc-1',
    clientId: CLIENT,
    documentType: 'trust_deed',
    filePath: `estate-docs/${CLIENT}/edoc-1.pdf`,
  });
});

describe('DELETE /estate-docs/:clientId/:docId', () => {
  it('removes the record once the file is gone', async () => {
    const res = await remove();
    expect(res.status).toBe(200);
    expect(kvStore.has(DOC_KEY)).toBe(false);
  });

  it('keeps the record when storage will not remove the file', async () => {
    fnaStorageErrors.remove = 'Storage refused';
    const res = await remove();
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/still there/) });
    expect(kvStore.has(DOC_KEY)).toBe(true);
  });
});
