/**
 * documents.ts — what a client can do to a document record.
 * ==========================================================
 *
 * The router checks that the caller may act for `:userId` (self, admin or the
 * assigned adviser). That was never the whole question:
 *
 *   - `PATCH` validated with `.passthrough()` and spread the result over the
 *     stored record, so a client could rewrite `filePath` on their OWN record
 *     to another client's file — and then download or delete it, because both
 *     trusted whatever path the record held.
 *   - `/link` stored any URL (the admin panel opens them with `window.open`),
 *     `DELETE` let a client remove the firm's record of what they were given,
 *     and `/email` let a client send firm-branded mail anywhere.
 *
 * Real: the router, its schemas and the client-access policy. Stubbed: the auth
 * guards (role-aware), storage and email.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { RequestOptions } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const storage = vi.hoisted(() => ({
  createBucket: vi.fn().mockResolvedValue({ error: null }),
  upload: vi.fn().mockResolvedValue({ error: null }),
  createSignedUrl: vi.fn().mockImplementation(async (path: string) => ({
    data: { signedUrl: `https://signed/${path}` },
    error: null,
  })),
  remove: vi.fn(async () => ({ error: null })),
}));
const email = vi.hoisted(() => ({ sendEmail: vi.fn(async () => true) }));

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAuth: makeRoleGate(['client', 'adviser', 'admin', 'super_admin'], 'AUTH', 'client'),
    requireAdmin: makeRoleGate(['admin', 'super_admin', 'super-admin'], 'FORBIDDEN_ADMIN'),
  };
});
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    storage: {
      listBuckets: async () => ({ data: [] }),
      createBucket: storage.createBucket,
      from: () => storage,
    },
  }),
}));
vi.mock('../email-service.ts', () => ({
  sendEmail: email.sendEmail,
  createEmailTemplate: vi.fn((c: string) => c),
  getFooterSettings: vi.fn(async () => ({})),
  getEmailTemplate: vi.fn(async () => null),
}));

const kv = await import('../kv_store.tsx');
const { kvStore, request, multipart } = await import('./helpers/contract-harness.ts');
const app = (await import('../documents.ts')).default;

const DOC_KEY = 'document:client-a:doc-1';
const stored = () => kvStore.get(DOC_KEY) as Record<string, unknown>;

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  kvStore.set(DOC_KEY, {
    id: 'doc-1',
    userId: 'client-a',
    type: 'document',
    title: 'Policy schedule',
    fileName: 'schedule.pdf',
    filePath: 'client-a/1700000000_schedule.pdf',
    status: 'new',
    isFavourite: false,
  });
});

const asClientA = { as: 'client', user: 'client-a' } as const;

describe('PATCH — nobody rewrites where the file lives', () => {
  it("ignores a client's attempt to repoint filePath at another client's file", async () => {
    const res = await request(app, '/client-a/doc-1', {
      ...asClientA,
      method: 'PATCH',
      body: {
        isFavourite: true,
        filePath: 'client-b/1700000000_tax-return.pdf',
        sourceSystem: 'record-of-advice',
      },
    });
    expect(res.status).toBe(200);
    expect(stored()).toMatchObject({
      filePath: 'client-a/1700000000_schedule.pdf',
      isFavourite: true,
    });
    expect(stored().sourceSystem).toBeUndefined();
  });

  it('lets a client change only their own view of the record', async () => {
    await request(app, '/client-a/doc-1', {
      ...asClientA,
      method: 'PATCH',
      body: { title: 'Renamed by client', status: 'reviewed' },
    });
    expect(stored()).toMatchObject({ title: 'Policy schedule', status: 'reviewed' });
  });

  it('lets an admin edit descriptive fields, still not the path', async () => {
    await request(app, '/client-a/doc-1', {
      as: 'admin',
      method: 'PATCH',
      body: { title: 'Renamed by admin', filePath: 'elsewhere/x.pdf' },
    });
    expect(stored()).toMatchObject({
      title: 'Renamed by admin',
      filePath: 'client-a/1700000000_schedule.pdf',
    });
  });
});

describe('download — only a file inside the owner folder is ever signed', () => {
  it('signs the owner’s own file', async () => {
    const res = await request(app, '/client-a/doc-1/download', asClientA);
    expect(res.status).toBe(200);
    expect(storage.createSignedUrl).toHaveBeenCalledWith('client-a/1700000000_schedule.pdf', 3600);
  });

  it('refuses a record whose path points into another client’s folder', async () => {
    kvStore.set(DOC_KEY, { ...stored(), filePath: 'client-b/1700000000_tax-return.pdf' });
    const res = await request(app, '/client-a/doc-1/download', asClientA);
    expect(res.status).toBe(404);
    expect(storage.createSignedUrl).not.toHaveBeenCalled();
  });

  it('refuses another client outright', async () => {
    const res = await request(app, '/client-a/doc-1/download', { as: 'client', user: 'client-b' });
    expect(res.status).toBe(403);
    expect(storage.createSignedUrl).not.toHaveBeenCalled();
  });
});

describe('staff-only actions', () => {
  it('a client cannot delete the firm’s record of their document', async () => {
    const res = await request(app, '/client-a/doc-1', { ...asClientA, method: 'DELETE' });
    expect(res.status).toBe(403);
    expect(storage.remove).not.toHaveBeenCalled();
    expect(stored()).toBeDefined();
  });

  it('an admin can, and only the file in the owner folder is removed', async () => {
    const res = await request(app, '/client-a/doc-1', { as: 'admin', method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(storage.remove).toHaveBeenCalledWith(['client-a/1700000000_schedule.pdf']);
    expect(kvStore.get(DOC_KEY)).toBeUndefined();
  });

  // Deleting the record anyway left the client's file stored with nothing
  // pointing at it, while the admin was told it was gone.
  it('keeps the record when storage will not remove the file', async () => {
    storage.remove.mockResolvedValueOnce({ error: { message: 'Storage refused' } } as never);
    const res = await request(app, '/client-a/doc-1', { as: 'admin', method: 'DELETE' });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/still there/) });
    expect(stored()).toBeDefined();
  });

  // A Record of Advice entry's filePath is a KV key, not a storage path, so the
  // owner-folder check refused it and no admin could delete one.
  it('the super admin can delete a Record of Advice entry, and storage is untouched', async () => {
    kvStore.set(DOC_KEY, {
      ...stored(),
      sourceSystem: 'record-of-advice',
      filePath: 'roa:generated:roa-1',
    });
    const res = await request(app, '/client-a/doc-1', { as: 'super_admin', method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(storage.remove).not.toHaveBeenCalled();
    expect(kvStore.get(DOC_KEY)).toBeUndefined();
  });

  it('a client cannot add a link record', async () => {
    const res = await request(app, '/client-a/link', {
      ...asClientA,
      method: 'POST',
      body: { title: 'x', url: 'https://example.com' },
    });
    expect(res.status).toBe(403);
  });

  it('an admin cannot store a javascript: link', async () => {
    const res = await request(app, '/client-a/link', {
      as: 'admin',
      method: 'POST',
      body: { title: 'x', url: 'javascript:alert(document.domain)' },
    });
    expect(res.status).toBe(400);
  });

  it('a client cannot send firm email from the documents route', async () => {
    const res = await request(app, '/client-a/email', {
      ...asClientA,
      method: 'POST',
      body: { documentIds: ['doc-1'], email: 'anyone@example.com', customMessage: '<b>hi</b>' },
    });
    expect(res.status).toBe(403);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

const download = '/client-a/doc-1/download';
const admin = { as: 'admin', user: 'admin-1' };
const remove = { ...admin, method: 'DELETE' };
const unavailable = { error: { message: 'Storage unavailable' }, data: null };
async function check(path: string, status: number, options: RequestOptions = asClientA) {
  const res = await request(app, path, options);
  const data = await res.json();
  expect(res.status, JSON.stringify(data)).toBe(status);
  return data;
}

describe('document history and permissions', () => {
  it('checks authentication before serving the documents status', async () => {
    await check('/', 401, { auth: false });
    expect(await check('/', 200)).toEqual({ service: 'documents', status: 'active' });
  });

  it('returns only visible records for the owner or their assigned adviser', async () => {
    kvStore.set('document:client-a:hidden', { id: 'hidden', isHidden: true });
    kvStore.set('document:client-a:empty', null);
    kvStore.set('document:client-a:invalid', {});
    kvStore.set('document:client-ab:foreign', { id: 'foreign' });
    const expected = { success: true, count: 1, documents: [stored()] };
    expect(await check('/client-a', 200)).toEqual(expected);
    const adviser = { as: 'adviser', user: 'staff-1' };
    await check('/client-a', 401, { auth: false });
    await check('/client-a', 403, adviser);
    kvStore.set('user_profile:client-a:personal_info', { adviserId: 'staff-1' });
    expect(await check('/client-a', 200, adviser)).toEqual(expected);
    await check('/client-a/doc-1', 403, { ...adviser, method: 'DELETE' });
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it('distinguishes missing records from invalid edits and leaves metadata unchanged', async () => {
    const patch = { ...asClientA, method: 'PATCH' };
    await check('/client-a/doc-1', 400, { ...patch, body: { isFavourite: 'yes' } });
    await check('/client-a/missing', 404, { ...patch, body: { isFavourite: true } });
    await check('/client-a/missing/download', 404);
    expect(stored().isFavourite).toBe(false);
    expect(storage.createSignedUrl).not.toHaveBeenCalled();
  });

  it('refuses to delete a document outside the owner folder even for an admin', async () => {
    kvStore.set(DOC_KEY, { ...stored(), filePath: 'client-a/../client-b/other.pdf' });
    await check('/client-a/doc-1', 404, remove);
    expect(storage.remove).not.toHaveBeenCalled();
    expect(stored()).toBeDefined();
  });

  it('returns an error when the storage provider cannot sign an ordinary file', async () => {
    storage.createSignedUrl.mockResolvedValueOnce(unavailable);
    expect(await check(download, 500)).toEqual({ success: false, error: 'Storage unavailable' });
  });
});

describe('document uploads', () => {
  const path = '/client-a/upload';
  const post = { ...asClientA, method: 'POST' };
  const filename = 'My policy (1).pdf';
  const file = { name: 'file', value: 'pdf', filename, type: 'application/pdf' };
  const form = (fields: Record<string, string> = {}) =>
    multipart([file, ...Object.entries(fields).map(([name, value]) => ({ name, value }))]);

  it('persists defaults and signs the sanitised path in the owner folder', async () => {
    const { document } = await check(path, 200, { ...post, form: form() });
    expect(document).toMatchObject({
      title: 'My policy (1)',
      fileName: file.filename,
      fileSize: 3,
      productCategory: 'General',
      filePath: expect.stringMatching(/^client-a\/\d+_My_policy__1_\.pdf$/),
      isHidden: false,
      policyNumber: '',
    });
    expect(kvStore.get('document:client-a:' + document.id)).toEqual(document);
    expect(storage.upload).toHaveBeenCalledWith(document.filePath, expect.anything(), {
      contentType: file.type,
      upsert: false,
    });
    expect(await check('/client-a/' + document.id + '/download', 200)).toMatchObject({
      url: 'https://signed/' + document.filePath,
      fileName: file.filename,
    });
  });

  it('retains staff pack metadata and keeps hidden uploads out of the client list', async () => {
    const pack = {
      packId: 'pack-1',
      packTitle: 'Policies',
      subcategory: 'Cover',
      uploadedBy: admin.user,
    };
    const fields = { title: 'Renewal', productCategory: 'Life', policyNumber: 'P1', ...pack };
    const upload = { ...admin, method: 'POST', form: form({ ...fields, isHidden: 'true' }) };
    const { document } = await check(path, 200, upload);
    expect(document).toMatchObject({ ...fields, isHidden: true });
    expect(kvStore.get('document:client-a:' + document.id)).toEqual(document);
    expect((await check('/client-a', 200)).documents).toEqual([stored()]);
  });

  it('rejects cross-client writes, malformed requests and missing file parts before storage', async () => {
    await check(path, 403, { ...post, user: 'client-b', form: form() });
    await check(path, 400, { ...post, body: {} });
    await check(path, 400, { ...post, form: multipart([{ name: 'title', value: 'Empty' }]) });
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('does not publish metadata when upload fails', async () => {
    storage.upload.mockResolvedValueOnce(unavailable).mockRejectedValueOnce(new Error('timeout'));
    for (const error of ['Storage unavailable', 'timeout']) {
      expect(await check(path, 500, { ...post, form: form() })).toEqual({ success: false, error });
    }
    expect([...kvStore.keys()]).toEqual([DOC_KEY]);
  });
});

const link = { title: 'Policy', url: 'https://example.org/policy' };
describe('document links', () => {
  it.each([
    {},
    { description: 'Terms', productCategory: 'Life', policyNumber: 'P1', uploadedBy: 'staff' },
  ])('deletes a client-visible link twice with metadata %j', async (metadata) => {
    const body = { ...link, ...metadata };
    const { document } = await check('/client-a/link', 200, { ...admin, method: 'POST', body });
    const defaults = {
      description: '',
      productCategory: 'General',
      policyNumber: '',
      uploadedBy: '',
    };
    const identity = { type: 'link', userId: 'client-a', status: 'new' };
    expect(document).toMatchObject({ ...defaults, ...body, ...identity });
    expect((await check('/client-a', 200)).documents).toContainEqual(document);
    const path = '/client-a/' + document.id;
    await check(path + '/download', 404);
    await check(path, 200, remove);
    expect(kvStore.has('document:client-a:' + document.id)).toBe(false);
    expect((await check(path, 200, remove)).success).toBe(true);
    expect(storage.remove).not.toHaveBeenCalled();
  });
});

describe('record of advice downloads', () => {
  const filePath = 'roa:generated:01';
  const blobStoragePath = 'client-a/advice.pdf';
  const pdf = 'application/pdf';
  const binary = 'application/octet-stream';
  beforeEach(() => {
    kvStore.set(DOC_KEY, { ...stored(), sourceSystem: 'record-of-advice', filePath });
  });

  it('provisions private storage once and prefers signed URLs over embedded bytes', async () => {
    for (const [fields, contentType] of [
      [{}, binary],
      [{ mimeType: pdf }, pdf],
      [{ contentType: pdf }, pdf],
    ] as const) {
      kvStore.set(filePath, { blobStoragePath, bytesBase64: 'YQ==', sha256: 'stored', ...fields });
      expect(await check(download, 200)).toMatchObject({
        url: 'https://signed/' + blobStoragePath,
        contentType,
        sha256: 'stored',
      });
    }
    kvStore.set(DOC_KEY, { ...stored(), contentType: binary, sha256: 'document' });
    expect(await check(download, 200)).toMatchObject({ contentType: binary, sha256: 'document' });
    expect(storage.createBucket).toHaveBeenCalledTimes(1);
    expect(storage.createBucket).toHaveBeenCalledWith(
      'make-91ed8379-documents',
      expect.objectContaining({ public: false }),
    );
    expect(storage.createSignedUrl).toHaveBeenCalledWith(blobStoragePath, 3600);
    storage.createSignedUrl.mockResolvedValueOnce(unavailable);
    expect((await check(download, 200)).url).toBe('data:application/octet-stream;base64,YQ==');
  });

  it.each([
    [{ downloadBase64: 'YQ==' }, binary],
    [{ bytesBase64: 'YQ==', mimeType: pdf }, pdf],
    [{ bytesBase64: 'YQ==', contentType: pdf }, pdf],
  ] as const)('reads legacy embedded payloads %j', async (record, contentType) => {
    kvStore.set(filePath, record);
    expect(await check(download, 200)).toMatchObject({
      url: 'data:' + contentType + ';base64,YQ==',
      contentType,
      fileName: 'schedule.pdf',
    });
  });

  it('prefers document metadata and fails cleanly when content disappears', async () => {
    kvStore.set(DOC_KEY, { ...stored(), contentType: pdf, sha256: 'document' });
    kvStore.set(filePath, { bytesBase64: 'YQ==', mimeType: binary, sha256: 'stored' });
    expect(await check(download, 200)).toMatchObject({ contentType: pdf, sha256: 'document' });
    kvStore.delete(filePath);
    expect((await check(download, 404)).success).toBe(false);
  });
});

it.each([
  ['getByPrefix', 'GET', '/client-a', undefined],
  ['get', 'GET', download, undefined],
  ['set', 'POST', '/client-a/link', link],
  ['set', 'PATCH', '/client-a/doc-1', { title: 'Edit' }],
  ['del', 'DELETE', '/client-a/doc-1', undefined],
] as const)('reports KV %s failure on %s %s', async (operation, method, path, body) => {
  kvStore.set(DOC_KEY, { type: 'link', ...link });
  vi.mocked(kv[operation]).mockRejectedValueOnce(new Error('offline'));
  const result = await check(path, 500, { ...admin, method, body });
  expect(result).toEqual({ success: false, error: 'offline' });
  expect(stored()).toEqual({ type: 'link', ...link });
});
