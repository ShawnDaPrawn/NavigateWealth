import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  kvStore,
  multipart,
  request,
  type MultipartPart,
  type RequestOptions,
} from './helpers/contract-harness.ts';
import app from '../brand-routes.ts';
import { BrandService } from '../brand-service.ts';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => 'test' } }));
afterAll(() => {
  vi.unstubAllGlobals();
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'FORBIDDEN',
  ),
}));
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));
const io = vi.hoisted(() => ({
  audit: vi.fn(async () => {}),
  listBuckets: vi.fn(),
  createBucket: vi.fn(),
  upload: vi.fn(),
  download: vi.fn(),
  remove: vi.fn(),
  createSignedUrl: vi.fn(),
}));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: io.audit } }));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    storage: { listBuckets: io.listBuckets, createBucket: io.createBucket, from: () => io },
  }),
}));

const bucket = 'make-91ed8379-brand-assets';
const variant = 'light_icon_only';
const icon = { name: 'variant', value: variant };
const file = (name = 'file', filename = 'print.pdf', type = 'application/pdf') => ({
  name,
  filename,
  type,
  value: 'abc',
});
const png = file('pngFile', 'preview.png', 'image/png');
const svg = file('svgFile', 'vector.svg', 'image/svg+xml');
const failed = { error: { message: 'Storage refused' } };

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  io.listBuckets.mockResolvedValue({ data: [{ name: bucket }] });
  io.createBucket.mockResolvedValue({ error: null });
  io.upload.mockResolvedValue({ error: null });
  io.remove.mockResolvedValue({ error: null });
  io.createSignedUrl.mockImplementation(async (path) => ({
    data: { signedUrl: 'signed/' + path },
  }));
});

async function call(path: string, options: RequestOptions = {}, status = 200) {
  const res = await request(app, path, { user: 'editor', ...options });
  const data = await res.json();
  expect(res.status, JSON.stringify(data)).toBe(status);
  return data;
}
const upload = (path: string, parts: MultipartPart[], status = 200) =>
  call(path, { method: 'POST', form: multipart(parts) }, status);
const put = (path: string, body: unknown) => call(path, { method: 'PUT', body });

describe('Brand administration', () => {
  it('allows public health checks and restricts brand data and changes to admins', async () => {
    expect(await call('/health', { auth: false })).toMatchObject({ status: 'active' });
    for (const [method, paths] of Object.entries({
      GET: [
        '/summary',
        '/logos',
        '/logos/signed-url?path=logo',
        '/colours',
        '/typography',
        '/collateral',
        '/guidelines',
      ],
      PUT: ['/colours', '/typography', '/guidelines/rules', '/guidelines/voice'],
      POST: ['/logos/upload', '/collateral/upload', '/guidelines/pdf'],
      DELETE: ['/logos/light_icon_only', '/collateral/a'],
    })) {
      for (const path of paths) {
        await call(path, { method, auth: false }, 401);
        await call(path, { method, as: 'client' }, 403);
      }
    }
    expect(io.createSignedUrl).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });

  it('counts persisted swatches, variants and collateral entries and reports the last update', async () => {
    expect(await call('/summary')).toMatchObject({
      logoCount: 0,
      colourCount: 0,
      collateralCount: 0,
      lastUpdated: null,
    });
    expect((await call('/colours')).palette).toBeNull();
    const palette = { swatches: [{ hex: '#fff' }, { hex: '#000' }] };
    expect((await put('/colours', palette)).palette).toEqual(palette);
    expect((await call('/colours')).palette).toEqual(palette);
    expect(io.audit).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'editor', action: 'brand_colours_updated' }),
    );
    await upload('/logos/upload', [icon, png, svg]);
    await upload('/collateral/upload', [file(), { name: 'name', value: 'Deck' }]);
    expect(await call('/summary')).toMatchObject({
      logoCount: 1,
      colourCount: 2,
      collateralCount: 1,
      lastUpdated: expect.stringMatching(/^\d{4}-/),
    });
  });

  it('persists typography even if the non-blocking audit fails', async () => {
    expect((await call('/typography')).config).toBeNull();
    const config = { fonts: [{ family: 'Inter', weights: [400, 700] }], scale: [], notes: 'Body' };
    io.audit.mockRejectedValueOnce(new Error('unavailable'));
    expect((await put('/typography', config)).config).toEqual(config);
    expect(io.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'brand_typography_updated' }),
    );
    expect((await call('/typography')).config).toEqual(config);
  });

  it('combines independent voice, rule and private PDF revisions', async () => {
    expect(await call('/guidelines')).toMatchObject({ guidelines: null, pdfUrl: null });
    const rules = [{ id: 'r', title: 'Spacing', description: 'Leave a border', order: 1 }];
    const voice = { tone: 'Friendly', terminology: 'Plain', notes: '' };
    await put('/guidelines/voice', { voice });
    expect((await call('/guidelines')).guidelines).toMatchObject({ voice, rules: [] });
    await put('/guidelines/rules', { rules, updatedBy: 'somebody else' });
    expect(io.audit).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'editor', metadata: { ruleCount: 1 } }),
    );
    await upload('/guidelines/pdf', [file()]);
    const { guidelines, pdfUrl } = await call('/guidelines');
    expect(guidelines).toMatchObject({
      rules,
      voice,
      pdfFileName: 'print.pdf',
      pdfStoragePath: expect.stringMatching(/^guidelines\/.+\.pdf$/),
    });
    expect(pdfUrl).toBe('signed/' + guidelines.pdfStoragePath);
    expect(io.createSignedUrl).toHaveBeenCalledWith(guidelines.pdfStoragePath, 3600);
  });
});

describe('Brand uploads', () => {
  it.each([
    ['/logos/upload', [png], /variant is required/i],
    ['/logos/upload', [{ name: 'variant', value: 'unknown' }, png], /invalid variant/i],
    ['/logos/upload', [icon], /logo file is required/i],
    ['/logos/upload', [icon, file('pngFile')], /pngFile must be/],
    ['/collateral/upload', [file()], /file and name/i],
    ['/collateral/upload', [{ name: 'name', value: 'Deck' }], /file and name/i],
    ['/guidelines/pdf', [icon], /PDF file required/],
  ] as const)('rejects invalid %s input (%#) before writing', async (path, parts, message) => {
    expect((await upload(path, [...parts], 400)).error).toMatch(message);
    expect(io.upload).not.toHaveBeenCalled();
    expect(io.audit).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });

  it('creates a private bucket on first upload, merges formats and signs the preferred display asset', async () => {
    io.listBuckets.mockResolvedValueOnce({ data: [] });
    const {
      logos: [first],
    } = await upload('/logos/upload', [icon, svg]);
    expect(io.createBucket).toHaveBeenCalledWith(bucket, { public: false });
    expect(first.fileName).toBe('vector.svg');
    const saved = await upload('/logos/upload', [
      icon,
      png,
      file('pdfFile'),
      { name: 'label', value: 'Mark' },
      { name: 'usageNotes', value: 'On white' },
      { name: 'uploadedBy', value: 'somebody else' },
    ]);
    expect(io.createBucket).toHaveBeenCalledTimes(1);
    expect(io.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'brand_logo_uploaded',
        actorId: 'editor',
        metadata: { variant, files: ['preview.png', 'print.pdf'] },
      }),
    );
    const { logos } = await call('/logos');
    expect(logos).toMatchObject([
      {
        variant,
        label: 'Mark',
        usageNotes: 'On white',
        fileName: 'preview.png',
        assets: [{ storagePath: first.storagePath }, { format: 'png' }, { format: 'pdf' }],
      },
    ]);
    const [logo] = logos;
    expect(logo.signedUrl).toBe('signed/' + logo.assets[1].storagePath);
    expect(io.upload).toHaveBeenCalledWith(logo.storagePath, new Uint8Array([97, 98, 99]), {
      contentType: 'image/png',
      upsert: true,
    });
    expect(saved.logos).toEqual(logos);
    for (const asset of logo.assets) expect(asset.signedUrl).toBe('signed/' + asset.storagePath);
    expect(JSON.stringify(kvStore.get('brand:logos:metadata'))).not.toContain('signed');
    expect(kvStore.get('brand:logos:metadata')).toMatchObject([{ uploadedBy: 'editor' }]);
    const updated = await upload('/logos/upload', [icon, file('pngFile', 'new.png', 'image/png')]);
    expect(updated.logos[0].assets).toMatchObject([
      { format: 'svg' },
      { format: 'pdf' },
      { fileName: 'new.png' },
    ]);
  });

  it.each([
    ['application/pdf', 'pdf'],
    ['image/svg+xml', 'svg'],
    ['image/jpeg', 'jpeg'],
    ['image/png', 'png'],
  ])(
    'normalizes legacy %s uploads and pre-existing single-file entries',
    async (mimeType, format) => {
      const filename = 'icon.' + format;
      const {
        logos: [entry],
      } = await upload('/logos/upload', [icon, file('file', filename, mimeType)]);
      expect(entry).toMatchObject({
        variant,
        label: variant,
        assets: [{ format, mimeType, fileSize: 3 }],
      });
      delete entry.assets;
      kvStore.set('brand:logos:metadata', [entry]);
      expect((await call('/logos')).logos).toMatchObject([
        { assets: [{ format, signedUrl: 'signed/' + entry.storagePath }] },
      ]);
    },
  );

  it('deletes every current format and historical version for just the requested variant', async () => {
    const {
      logos: [entry],
    } = await upload('/logos/upload', [icon, png, svg]);
    entry.previousVersions = [{ storagePath: 'old.png' }];
    kvStore.set('brand:logos:metadata', [entry]);
    await upload('/logos/upload', [{ name: 'variant', value: 'dark_icon_only' }, png]);
    const { logos } = await call('/logos/' + variant, { method: 'DELETE' });
    expect(logos).toMatchObject([
      { variant: 'dark_icon_only', signedUrl: expect.stringMatching(/^signed\/logos\//) },
    ]);
    expect(io.remove).toHaveBeenCalledWith([
      entry.assets[0].storagePath,
      entry.assets[1].storagePath,
      'old.png',
    ]);
    expect(io.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'brand_logo_deleted',
        actorId: 'editor',
        metadata: { variant },
      }),
    );
  });

  it('requires a signing path and returns no link if storage refuses the request', async () => {
    await call('/logos/signed-url', {}, 400);
    expect(io.createSignedUrl).not.toHaveBeenCalled();
    const path = '/logos/signed-url?path=logos%2Ficon.png';
    expect((await call(path)).url).toBe('signed/logos/icon.png');
    expect(io.createSignedUrl).toHaveBeenCalledWith('logos/icon.png', 3600);
    io.createSignedUrl.mockResolvedValueOnce(failed);
    expect((await call(path)).url).toBeNull();
  });

  it('keeps collateral available when signing fails, then removes only its own file', async () => {
    const {
      items: [deck],
    } = await upload('/collateral/upload', [file(), { name: 'name', value: 'Deck' }]);
    expect(deck).toMatchObject({
      category: 'other',
      description: '',
      uploadedBy: 'editor',
      signedUrl: 'signed/' + deck.storagePath,
    });
    const { signedUrl: _link, ...stored } = deck;
    expect(kvStore.get('brand:collateral:index')).toEqual([stored]);
    const item = { ...stored, name: 'Handout' };
    expect(await new BrandService().upsertCollateral(item)).toEqual([item]);
    io.createSignedUrl.mockResolvedValueOnce(failed);
    expect((await call('/collateral')).items).toEqual([{ ...item, signedUrl: null }]);
    expect((await call('/collateral')).items[0].signedUrl).toBe('signed/' + deck.storagePath);
    expect((await call('/collateral/' + deck.id, { method: 'DELETE' })).items).toEqual([]);
    expect(io.remove).toHaveBeenCalledWith([deck.storagePath]);
    expect((await call('/collateral')).items).toEqual([]);
  });

  it('answers a removal with links to the files that are left', async () => {
    const {
      items: [deck],
    } = await upload('/collateral/upload', [file(), { name: 'name', value: 'Deck' }]);
    const { items } = await upload('/collateral/upload', [file(), { name: 'name', value: 'Card' }]);
    expect(items).toMatchObject([
      { name: 'Deck' },
      { signedUrl: 'signed/' + items[1].storagePath },
    ]);
    expect((await call('/collateral/' + deck.id, { method: 'DELETE' })).items).toEqual([items[1]]);
  });

  it('stores a file whatever its name holds, and keeps the name', async () => {
    // The characters Supabase Storage takes in a path; any other is refused as an invalid key.
    const allowed = /^[\w/!.*'() &$@=;:+,?-]+$/;
    const name = 'Brochure – “préparé” [v2].pdf';
    const { items } = await upload('/collateral/upload', [
      file('file', name),
      { name: 'name', value: 'Brochure' },
    ]);
    expect(items[0].fileName).toBe(name);
    expect(items[0].storagePath).toMatch(allowed);
    const { logos } = await upload('/logos/upload', [icon, file('pngFile', 'möwe', 'image/png')]);
    expect(logos[0]).toMatchObject({
      fileName: 'möwe',
      storagePath: expect.stringMatching(allowed),
    });
    expect(logos[0].storagePath).toMatch(/\.png$/);
    for (const [path] of io.upload.mock.calls) expect(path).toMatch(allowed);
  });

  it('does not publish logo metadata or a success audit when storage fails', async () => {
    await upload('/logos/upload', [icon, svg]);
    const original = structuredClone(kvStore.get('brand:logos:metadata'));
    const lastUpdated = kvStore.get('brand:meta:last_updated');
    io.audit.mockClear();
    io.upload.mockResolvedValueOnce(failed);
    expect((await upload('/logos/upload', [icon, png], 500)).code).toBe('INTERNAL_ERROR');
    expect(io.audit).not.toHaveBeenCalled();
    expect(kvStore.get('brand:logos:metadata')).toEqual(original);
    expect(kvStore.get('brand:meta:last_updated')).toBe(lastUpdated);
  });

  it('returns raw bytes for embedding and falls back to null for unavailable assets', async () => {
    const load = () => new BrandService().downloadBrandAsset('logos/a.png');
    const bytes = new Uint8Array([0, 255, 13]);
    io.download
      .mockResolvedValueOnce({ data: { arrayBuffer: async () => bytes.buffer } })
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce({ data: null })
      .mockRejectedValueOnce(new Error('offline'));
    expect(await load()).toEqual(bytes);
    expect(io.download).toHaveBeenCalledWith('logos/a.png');
    expect(await load()).toBeNull();
    expect(await load()).toBeNull();
    expect(await load()).toBeNull();
  });
});
