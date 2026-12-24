// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from '@zip.js/zip.js';
import {
  cleanupOldZips,
  generateEncryptedZip,
  uploadChunk,
  uploadTempFile,
} from '../resources-zip-service.ts';

const { storage, bucket, guard } = vi.hoisted(() => {
  const bucket = {
    list: vi.fn(),
    remove: vi.fn(),
    upload: vi.fn(),
    createSignedUrl: vi.fn(),
    createSignedUploadUrl: vi.fn(),
  };
  return {
    bucket,
    storage: { listBuckets: vi.fn(), createBucket: vi.fn(), from: vi.fn(() => bucket) },
    guard: vi.fn(),
  };
});
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ storage }) }));
vi.mock('../ssrf-guard.ts', () => ({ assertPublicHttpUrlResolved: guard }));
vi.mock('../stderr-logger.ts', () => ({
  logger: {},
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

const name = 'make-91ed8379-resource-zips';
const source = 'https://storage.invalid/';
const destination = 'https://upload.invalid/';
const external = 'https://example.test/terms';
const password = 'test-only';
const request = vi.fn<typeof fetch>();
const remove = vi.fn();
const openFiles = new Set<string>();
const files = new Map<string, Uint8Array>();
const uploads: Uint8Array[] = [];
let stall = false;

// Simulate Deno's positional file API with deliberately short writes. The ZIP
// writer, reader and network response streams are real.
function open(path: string, opts: { read?: boolean; truncate?: boolean }) {
  if (opts.read && !files.has(path)) throw new Error('No file');
  if (opts.truncate || !files.has(path)) files.set(path, new Uint8Array());
  openFiles.add(path);
  let position = 0;
  const bytes = () => files.get(path)!;
  return {
    seek: (offset: number) => {
      position = offset;
    },
    truncate: (size: number) => files.set(path, bytes().slice(0, size)),
    write: (chunk: Uint8Array) => {
      if (stall && path.endsWith('.tmp')) return 0;
      const written = Math.min(chunk.length, 3);
      const data = new Uint8Array(Math.max(bytes().length, position + written));
      data.set(bytes());
      data.set(chunk.subarray(0, written), position);
      files.set(path, data);
      position += written;
      return written;
    },
    get readable() {
      return new Response(bytes().slice()).body!;
    },
    stat: () => ({ size: bytes().length }),
    close: () => openFiles.delete(path),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  stall = false;
  uploads.length = 0;
  files.clear();
  openFiles.clear();
  vi.stubGlobal('Deno', {
    env: { get: () => '' },
    mkdir: vi.fn(),
    open,
    remove,
    SeekMode: { Start: 0 },
  });
  vi.stubGlobal('fetch', request);
  storage.listBuckets.mockResolvedValue({ data: [{ name }] });
  bucket.createSignedUrl.mockImplementation(async (path: string) => ({
    data: { signedUrl: source + path },
  }));
  bucket.createSignedUploadUrl.mockResolvedValue({ data: { signedUrl: destination } });
  bucket.remove.mockResolvedValue({ error: null });
  bucket.upload.mockResolvedValue({ error: null });
  request.mockImplementation(async (url, init) => {
    if (url === destination) {
      const bytes = new Uint8Array(await new Response(init?.body).arrayBuffer());
      uploads.push(bytes);
      return new Response('ok');
    }
    return new Response(String(url).split('/').pop());
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function contents() {
  const reader = new ZipReader(new Uint8ArrayReader(uploads.at(-1)!), { useWebWorkers: false });
  try {
    const result: Record<string, string> = {};
    for (const entry of await reader.getEntries()) {
      if (entry.directory) continue;
      expect(entry.encrypted).toBe(true);
      result[entry.filename] = new TextDecoder().decode(
        await entry.getData(new Uint8ArrayWriter(), { password, checkSignature: true }),
      );
    }
    return result;
  } finally {
    await reader.close();
  }
}

const chunks = { name: 'Policy 1.pdf', folder: 'Member Docs/', runId: 'parts', chunkCount: 2 };
const direct = { name: 'statement.txt', path: 'temp/statement' };
const url = { name: 'terms.pdf', url: external };

it('includes all supplied files byte-for-byte and signs only the completed upload', async () => {
  request
    .mockResolvedValueOnce(new Response('first-'))
    .mockResolvedValueOnce(new Response('second'));
  const result = await generateEncryptedZip([chunks, direct, url], password);
  expect(await contents()).toEqual({
    'Member Docs/Policy_1.pdf': 'first-second',
    'statement.txt': 'statement',
    'terms.pdf': 'terms',
  });
  expect(guard).toHaveBeenCalledWith(external);
  expect(request).toHaveBeenCalledWith(external, { redirect: 'manual' });
  expect(request).toHaveBeenCalledWith(
    destination,
    expect.objectContaining({
      method: 'PUT',
      headers: expect.objectContaining({
        'Content-Length': String(uploads[0].length),
        'Content-Type': 'application/zip',
      }),
    }),
  );
  const [archive] = bucket.createSignedUploadUrl.mock.calls[0];
  expect(bucket.createSignedUrl).toHaveBeenCalledWith(archive, 86400);
  expect(result).toEqual({ downloadUrl: source + archive });
  expect(bucket.remove).toHaveBeenCalledWith(['chunks/parts/0', 'chunks/parts/1']);
  expect(openFiles.size).toBe(0);
  expect(remove).toHaveBeenCalledWith(expect.stringMatching(/^\/tmp\//), { recursive: true });
});

it.each([{ name: 'no-source.pdf' }, { name: '', path: 'temp/unnamed' }, direct])(
  'rejects incomplete or duplicate entries after a valid file: %j',
  async (missing) => {
    await expect(generateEncryptedZip([direct, missing], password)).rejects.toMatchObject({
      code: 'ZIP_ERROR',
      statusCode: 500,
    });
    expect(bucket.createSignedUploadUrl).not.toHaveBeenCalled();
    expect(openFiles.size).toBe(0);
    expect(remove).toHaveBeenCalledOnce();
  },
);

it.each([
  { kind: 'missing chunk', file: chunks },
  { kind: 'unavailable storage file', file: direct },
  { kind: 'external size limit', file: url },
  { kind: 'stalled disk', file: direct },
])('exhausts retries without publishing a partial archive on $kind', async ({ kind, file }) => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  stall = kind === 'stalled disk';
  if (!stall)
    request.mockImplementation(async () =>
      file === url
        ? new Response('oversized', { headers: { 'Content-Length': String(26 * 1024 * 1024) } })
        : new Response('missing', { status: 404 }),
    );
  const failure = expect(generateEncryptedZip([file], password)).rejects.toMatchObject({
    code: 'ZIP_ERROR',
  });
  await vi.runAllTimersAsync();
  await failure;
  expect(request).toHaveBeenCalledTimes(3);
  expect(bucket.createSignedUploadUrl).not.toHaveBeenCalled();
  expect(bucket.remove).not.toHaveBeenCalled();
  expect(openFiles.size).toBe(0);
  expect(remove).toHaveBeenCalledOnce();
});

it('truncates a partly streamed second chunk on retry while preserving the first one', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const interrupted = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('incomplete'));
    },
    pull(controller) {
      controller.error(new Error('Connection reset'));
    },
  });
  request
    .mockResolvedValueOnce(new Response('part-'))
    .mockResolvedValueOnce(new Response(interrupted))
    .mockResolvedValueOnce(new Response('two'));
  const result = generateEncryptedZip([chunks], password);
  await vi.runAllTimersAsync();
  await result;
  expect(await contents()).toEqual({ 'Member Docs/Policy_1.pdf': 'part-two' });
  expect(bucket.createSignedUrl.mock.calls.slice(0, 3)).toEqual([
    ['chunks/parts/0', 600],
    ['chunks/parts/1', 600],
    ['chunks/parts/1', 600],
  ]);
  expect(bucket.remove).toHaveBeenCalledExactlyOnceWith(['chunks/parts/0', 'chunks/parts/1']);
});

it('reopens the full archive stream and refreshes the upload URL after a rejected PUT', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  request
    .mockResolvedValueOnce(new Response('review'))
    .mockImplementationOnce(async (_url, init) => {
      uploads.push(new Uint8Array(await new Response(init?.body).arrayBuffer()));
      return new Response('unavailable', { status: 503 });
    });
  const result = generateEncryptedZip([direct], password);
  await vi.runAllTimersAsync();
  await result;
  expect(bucket.createSignedUploadUrl).toHaveBeenCalledTimes(2);
  expect(uploads).toHaveLength(2);
  expect(uploads[0].length).toBeGreaterThan(0);
  expect(uploads[1]).toEqual(uploads[0]);
  expect(await contents()).toEqual({ 'statement.txt': 'review' });
  expect(openFiles.size).toBe(0);
});

it.each([{ error: new Error('Could not sign archive') }, { data: { signedUrl: '' } }])(
  'preserves source chunks when the final download URL is unavailable (%#)',
  async (failure) => {
    bucket.createSignedUrl.mockImplementation(async (path: string) =>
      path.endsWith('.zip') ? failure : { data: { signedUrl: source + path } },
    );
    await expect(generateEncryptedZip([chunks], password)).rejects.toMatchObject({
      code: 'ZIP_ERROR',
    });
    expect(uploads).toHaveLength(1);
    expect(bucket.remove).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledOnce();
    expect(openFiles.size).toBe(0);
  },
);

it('creates a private bucket, stores a sanitized filename and signs temporary files for one day', async () => {
  storage.listBuckets.mockResolvedValueOnce({ data: [] });
  const file = new File(['test'], 'A B.pdf', { type: 'application/pdf' });
  const { path, url } = await uploadTempFile(file, 'Policy');
  expect(storage.createBucket).toHaveBeenCalledWith(name, {
    public: false,
    fileSizeLimit: 52428800,
  });
  expect(path).toMatch(/^temp\/[^/]+\/Policy\/A_B.pdf$/);
  expect(bucket.upload).toHaveBeenCalledWith(path, file, { upsert: false, contentType: file.type });
  expect(bucket.createSignedUrl).toHaveBeenCalledWith(path, 86400);
  expect(url).toBe(source + path);
});

it('allows chunk retries but never returns a path or signs a failed upload', async () => {
  const chunk = new File(['part'], 'part.bin');
  await expect(uploadChunk('parts', 2, chunk)).resolves.toEqual({ path: 'chunks/parts/2' });
  expect(bucket.upload).toHaveBeenCalledWith('chunks/parts/2', chunk, {
    upsert: true,
    contentType: 'application/octet-stream',
  });
  bucket.upload.mockResolvedValue({ error: new Error('quota') });
  await expect(uploadChunk('parts', 3, chunk)).rejects.toThrow('quota');
  await expect(uploadTempFile(chunk)).rejects.toThrow('quota');
  expect(bucket.createSignedUrl).not.toHaveBeenCalled();
});

it('removes only archives strictly older than seven days', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-08T00:00:00Z'));
  bucket.list.mockResolvedValueOnce({
    data: [
      { name: 'expired.zip', created_at: '2025-12-31T23:59:59Z' },
      { name: 'current.zip', created_at: '2026-01-01T00:00:00Z' },
      { name: 'temp' },
    ],
  });
  await cleanupOldZips();
  expect(bucket.remove).toHaveBeenCalledExactlyOnceWith(['expired.zip']);
});
