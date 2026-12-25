// @vitest-environment node

/**
 * Estate document storage, retrieval and deletion. A client's estate document (a scanned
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
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeFnaSupabaseMock(),
);
vi.mock('../fna-intake-adviser-resolver.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAdviserResolverMock(),
);
vi.mock('../auth-mw.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAuthMwMockForFna(),
);

import { kvStore } from './helpers/contract-harness.ts';
import {
  resetFnaHarness,
  seedFnaUser,
  fnaStorageErrors,
  fnaStorageUploads,
} from './helpers/fna-routes-harness.ts';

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

describe('client estate document storage', () => {
  const root = '/estate-docs/' + CLIENT;
  const headers = { Authorization: 'Bearer admin' };
  const read = (suffix = '') => app.request(root + suffix, { headers });
  function form(type = 'application/pdf', name = 'deed.pdf') {
    const body = new FormData();
    body.set('file', new File(['sample'], name, { type }));
    body.set('title', 'Family trust');
    body.set('documentType', 'trust_deed');
    return body;
  }
  function upload(body: FormData) {
    return app.request(root + '/upload', { method: 'POST', headers, body });
  }

  it.each(['file', 'title', 'documentType'])(
    'rejects a missing %s before storage',
    async (field) => {
      const body = form();
      body.delete(field);
      expect((await upload(body)).status).toBe(400);
      expect(fnaStorageUploads).toHaveLength(0);
      expect(kvStore.size).toBe(1);
    },
  );

  it('rejects a disallowed MIME type even with a PDF extension', async () => {
    expect((await upload(form('text/plain'))).status).toBe(400);
    expect(fnaStorageUploads).toHaveLength(0);
  });

  it('does not register the document if the file cannot be stored', async () => {
    fnaStorageErrors.upload = 'Storage full';
    const response = await upload(form());
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      success: false,
      error: expect.stringContaining('Storage full'),
    });
    expect(kvStore.size).toBe(1);
  });

  it('keeps uploads in the owner folder and issues download links for the saved path', async () => {
    const body = form();
    body.set('signingDate', '2026-02-01');
    body.set('notes', 'Signed');
    const response = await upload(body);
    expect(response.status).toBe(200);
    const { data } = await response.json();
    const path = 'estate-docs/' + CLIENT + '/' + data.id + '.pdf';
    const bucket = 'make-91ed8379-legal-docs';
    expect(fnaStorageUploads).toEqual([{ bucket, path }]);
    expect(kvStore.get('estate_doc:' + CLIENT + ':' + data.id)).toMatchObject({
      fileName: 'deed.pdf',
      filePath: path,
      clientId: CLIENT,
      documentType: 'trust_deed',
      title: 'Family trust',
      signingDate: '2026-02-01',
      notes: 'Signed',
      fileSize: 6,
    });
    const download = await read('/' + data.id + '/download');
    expect(await download.json()).toEqual({
      success: true,
      url: 'https://signed.test/' + bucket + '/' + path,
      fileName: 'deed.pdf',
    });
  });

  it('stores an undated scan and identifies the uploader even without email', async () => {
    seedFnaUser('admin', { id: 'admin-1', email: '', role: 'admin' });
    const response = await upload(form('image/png', 'scan.png'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: { notes: '', signingDate: null, uploadedBy: 'admin-1', mimeType: 'image/png' },
    });
  });

  it('lists only this client in descending order and puts undated documents last', async () => {
    kvStore.set('estate_doc:other:private', { id: 'private' });
    for (const year of [2023, 2025])
      kvStore.set(DOC_KEY + year, { id: String(year), uploadedAt: year + '-02-01' });
    const response = await read();
    expect(await response.json()).toMatchObject({
      data: [{ id: '2025' }, { id: '2023' }, { id: 'edoc-1' }],
    });
  });

  it('distinguishes missing documents from signed link failures', async () => {
    expect((await read('/missing/download')).status).toBe(404);
    fnaStorageErrors.signedUrl = 'Cannot sign';
    const result = await read('/edoc-1/download');
    expect(result.status).toBe(500);
    expect(await result.json()).not.toHaveProperty('url');
    kvStore.delete(DOC_KEY);
    expect((await remove()).status).toBe(404);
  });

  it.each(['', '/edoc-1/download', '/upload', '/edoc-1'])(
    'refuses access by another client at %s',
    async (suffix) => {
      seedFnaUser('other', { id: 'other-client', email: 'other@example.org', role: 'client' });
      const method = suffix === '/upload' ? 'POST' : suffix === '/edoc-1' ? 'DELETE' : 'GET';
      const result = await app.request(root + suffix, {
        method,
        headers: { Authorization: 'Bearer other' },
      });
      expect(result.status).toBe(403);
      expect(kvStore.has(DOC_KEY)).toBe(true);
      expect(fnaStorageUploads).toHaveLength(0);
    },
  );
});
