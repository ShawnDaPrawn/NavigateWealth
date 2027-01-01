/**
 * social-assets-storage.ts — the bucket's shape.
 *
 * A bucket's file size limit and MIME list are fixed when it is created, and an
 * earlier version of this module created this one image-only at 10MB. Anywhere
 * that version ran first, every video would be refused by Storage after passing
 * our own validation, and shipping a wider `createBucket` call would never fix
 * it because creation is skipped for a bucket that already exists. So the
 * reconcile-on-existing path is the thing worth pinning.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const api = vi.hoisted(() => ({
  from: vi.fn(),
  listBuckets: vi.fn(async () => ({ data: [] as Array<{ name: string }>, error: null })),
  createBucket: vi.fn(async () => ({ data: null, error: null })),
  updateBucket: vi.fn(async () => ({ data: null, error: null })),
}));

vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ storage: api }),
}));
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import {
  ensureSocialAssetsBucket,
  uploadPublicBytes,
  uploadPublicImage,
  publishPrivateImage,
  downloadForUpload,
  removePublicObject,
  resetBucketCache,
  SOCIAL_ASSETS_BUCKET,
  SOCIAL_ASSETS_BUCKET_LIMIT,
  SOCIAL_ASSETS_IMAGE_TYPES,
  SOCIAL_ASSETS_VIDEO_TYPES,
} from '../social/social-assets-storage.ts';

const EXPECTED = {
  public: true,
  fileSizeLimit: SOCIAL_ASSETS_BUCKET_LIMIT,
  allowedMimeTypes: [...SOCIAL_ASSETS_IMAGE_TYPES, ...SOCIAL_ASSETS_VIDEO_TYPES],
};

beforeEach(() => {
  vi.clearAllMocks();
  resetBucketCache();
  api.listBuckets.mockResolvedValue({ data: [], error: null });
  api.createBucket.mockResolvedValue({ data: null, error: null });
  api.updateBucket.mockResolvedValue({ data: null, error: null });
});

describe('ensureSocialAssetsBucket', () => {
  it('creates the bucket public, with video allowed, when it is not there', async () => {
    await ensureSocialAssetsBucket();
    expect(api.createBucket).toHaveBeenCalledWith(SOCIAL_ASSETS_BUCKET, EXPECTED);
    expect(api.updateBucket).not.toHaveBeenCalled();
  });

  it('widens a bucket an older version created narrow', async () => {
    api.listBuckets.mockResolvedValue({ data: [{ name: SOCIAL_ASSETS_BUCKET }], error: null });
    await ensureSocialAssetsBucket();
    expect(api.createBucket).not.toHaveBeenCalled();
    expect(api.updateBucket).toHaveBeenCalledWith(SOCIAL_ASSETS_BUCKET, EXPECTED);
  });

  it('carries on when the bucket cannot be widened', async () => {
    // Uploads inside the old limits still work; a 500 on someone's upload
    // would be a worse answer than a line in the log.
    api.listBuckets.mockResolvedValue({ data: [{ name: SOCIAL_ASSETS_BUCKET }], error: null });
    api.updateBucket.mockResolvedValue({ data: null, error: { message: 'not the owner' } });
    await expect(ensureSocialAssetsBucket()).resolves.toBeUndefined();
  });

  it('still throws when the bucket cannot be created at all', async () => {
    api.createBucket.mockResolvedValue({ data: null, error: { message: 'quota exceeded' } });
    await expect(ensureSocialAssetsBucket()).rejects.toThrow(/quota exceeded/);
  });

  it('tolerates a bucket created by another isolate in the same moment', async () => {
    api.createBucket.mockResolvedValue({ data: null, error: { message: 'Bucket already exists' } });
    await expect(ensureSocialAssetsBucket()).resolves.toBeUndefined();
  });

  it('asks the API once per isolate, however many uploads arrive', async () => {
    await ensureSocialAssetsBucket();
    await ensureSocialAssetsBucket();
    await ensureSocialAssetsBucket();
    expect(api.listBuckets).toHaveBeenCalledTimes(1);
  });
});

describe('storage for scheduled posts', () => {
  const source = 'https://cdn.example.test/temporary';
  const dest = 'week-10/cover.png';
  const url = 'https://assets.example.test/' + dest;
  const bytes = new Uint8Array([1, 2, 3]);
  const failure = { error: { message: 'denied' } };
  const fetchImage = vi.fn();
  const download = vi.fn();
  const upload = vi.fn();
  const remove = vi.fn();
  const getPublicUrl = vi.fn(() => ({ data: { publicUrl: url } }));

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchImage.mockReset());
    download.mockReset();
    upload.mockReset().mockResolvedValue({ error: null });
    remove.mockReset().mockResolvedValue({ error: null });
    api.from.mockImplementation((bucket) => {
      if (bucket === 'private') return { download };
      if (bucket === SOCIAL_ASSETS_BUCKET) return { upload, getPublicUrl, remove };
      throw new Error('Unexpected bucket');
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('checks the advertised size before reading and enforces the limit again on the bytes', async () => {
    const read = vi.fn();
    const tooBig = new Response(new ReadableStream({ pull: read }, { highWaterMark: 0 }), {
      headers: { 'content-length': '12' },
    });
    fetchImage.mockResolvedValueOnce(tooBig).mockResolvedValueOnce(new Response(bytes));
    await expect(downloadForUpload(source, 2)).rejects.toThrow(/larger than the limit/);
    expect(read).not.toHaveBeenCalled();
    await expect(downloadForUpload(source, 2)).rejects.toThrow(/larger than the limit/);
    expect(upload).not.toHaveBeenCalled();
  });

  it.each([
    ['image/webp; charset=binary', 'image/webp'],
    ['', ''],
  ])('accepts the limit and normalizes %s', async (header, contentType) => {
    fetchImage.mockResolvedValue(
      new Response(bytes, { headers: header ? { 'content-type': header } : {} }),
    );
    expect(await downloadForUpload(source, 3)).toEqual({ bytes, contentType });
  });

  it.each(['http://127.0.0.1:8000/', 'http://169.254.169.254/latest/meta-data/'])(
    'does not ask for %s, and tells the caller why',
    async (inner) => {
      fetchImage.mockResolvedValue(
        new Response(null, { status: 302, headers: { location: inner } }),
      );
      for (const address of [inner, source]) {
        const refused = downloadForUpload(address, 5);
        await expect(refused).rejects.toMatchObject({ statusCode: 400 });
        await expect(refused).rejects.toThrow(/Could not fetch .*private or reserved address/);
      }
      expect(fetchImage.mock.calls.map(([asked]) => asked)).toEqual([source]);
    },
  );

  it('raises provider errors before attempting to write', async () => {
    fetchImage.mockResolvedValue(new Response(null, { status: 404 }));
    await expect(downloadForUpload(source, 5)).rejects.toThrow(/HTTP 404/);
    expect(upload).not.toHaveBeenCalled();
  });

  it('rechecks the bucket on retry after setup failed, then reuses it', async () => {
    api.createBucket.mockResolvedValueOnce(failure);
    const publish = () => uploadPublicBytes(bytes, dest, 'image/png');
    await expect(publish()).rejects.toThrow(/create social assets bucket: denied/);
    expect(upload).not.toHaveBeenCalled();
    expect(await publish()).toBe(url);
    await ensureSocialAssetsBucket();
    expect(api.listBuckets).toHaveBeenCalledTimes(2);
    expect(upload).toHaveBeenCalledOnce();
  });

  it('replaces a generated image but protects an existing manual upload', async () => {
    expect(await uploadPublicImage(bytes, dest)).toBe(url);
    expect(upload).toHaveBeenCalledWith(dest, bytes, { contentType: 'image/jpeg', upsert: true });
    expect(await uploadPublicBytes(bytes, dest, 'image/png')).toBe(url);
    expect(upload).toHaveBeenLastCalledWith(dest, bytes, {
      contentType: 'image/png',
      upsert: false,
    });
    expect(getPublicUrl).toHaveBeenLastCalledWith(dest);
  });

  it('copies a private preview to the stable path and removes just that copy', async () => {
    download.mockResolvedValue({
      data: { type: 'image/webp', arrayBuffer: async () => bytes.buffer },
    });
    expect(await publishPrivateImage('private', 'tmp', dest)).toBe(url);
    expect(download).toHaveBeenCalledWith('tmp');
    expect(upload).toHaveBeenCalledWith(dest, bytes, { contentType: 'image/webp', upsert: true });
    await removePublicObject(dest);
    expect(remove).toHaveBeenCalledExactlyOnceWith([dest]);
  });

  it('does not create a public copy if the source is missing or inaccessible', async () => {
    download.mockResolvedValueOnce(failure).mockResolvedValueOnce({ data: null });
    await expect(publishPrivateImage('private', 'tmp', dest)).rejects.toThrow(/tmp: denied/);
    await expect(publishPrivateImage('private', 'tmp', dest)).rejects.toThrow(/tmp: no data/);
    expect(api.listBuckets).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it('propagates storage failures without advertising any public URL', async () => {
    download.mockResolvedValue({ data: { arrayBuffer: async () => bytes.buffer } });
    upload.mockResolvedValue(failure);
    remove.mockResolvedValue(failure);
    await expect(uploadPublicBytes(bytes, dest, 'image/png')).rejects.toThrow(
      /upload failed: denied/,
    );
    await expect(uploadPublicImage(bytes, dest)).rejects.toThrow(/upload failed: denied/);
    await expect(publishPrivateImage('private', 'tmp', dest)).rejects.toThrow(
      /upload failed: denied/,
    );
    expect(upload).toHaveBeenLastCalledWith(dest, bytes, {
      contentType: 'image/png',
      upsert: true,
    });
    expect(getPublicUrl).not.toHaveBeenCalled();
    await expect(removePublicObject(dest)).rejects.toThrow(/delete failed: denied/);
  });
});
