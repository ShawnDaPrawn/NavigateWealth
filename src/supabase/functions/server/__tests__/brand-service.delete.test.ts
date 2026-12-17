/**
 * BrandService.deleteLogo / deleteCollateral — an entry goes only once its
 * stored files are gone.
 *
 * Both used to ignore what Storage answered and drop the entry regardless, so a
 * refusal left the files stored with nothing pointing at them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const storage = vi.hoisted(() => ({
  remove: vi.fn(async (_paths: string[]) => ({ data: [], error: null as unknown })),
}));

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({ storage: { from: () => ({ remove: storage.remove }) } }),
}));

import { kvStore } from './helpers/contract-harness.ts';
import { BrandService } from '../brand-service.ts';

const LOGOS = 'brand:logos:metadata';
const COLLATERAL = 'brand:collateral:index';
const refused = { data: null, error: { message: 'Storage refused' } };

beforeEach(() => {
  kvStore.clear();
  storage.remove.mockReset().mockResolvedValue({ data: [], error: null });
  kvStore.set(LOGOS, [
    {
      id: 'logo-1',
      variant: 'light_icon_only',
      label: 'Icon',
      fileName: 'icon.png',
      storagePath: 'logos/icon.png',
      mimeType: 'image/png',
      fileSize: 10,
      uploadedAt: '2026-01-01T00:00:00.000Z',
      uploadedBy: 'admin-1',
    },
  ]);
  kvStore.set(COLLATERAL, [
    { id: 'col-1', name: 'Letterhead', storagePath: 'collateral/letterhead.pdf' },
  ]);
});

describe('BrandService deletes', () => {
  it('removes a logo once its file is gone', async () => {
    const logos = await new BrandService().deleteLogo('light_icon_only');
    expect(storage.remove).toHaveBeenCalledWith(['logos/icon.png']);
    expect(logos).toEqual([]);
    expect(kvStore.get(LOGOS)).toEqual([]);
  });

  it('keeps a logo when storage will not remove its file', async () => {
    storage.remove.mockResolvedValueOnce(refused);
    await expect(new BrandService().deleteLogo('light_icon_only')).rejects.toMatchObject({
      statusCode: 502,
      code: 'BRAND_ASSET_REMOVE_FAILED',
    });
    expect(kvStore.get(LOGOS)).toHaveLength(1);
  });

  it('removes a collateral item once its file is gone', async () => {
    expect(await new BrandService().deleteCollateral('col-1')).toEqual([]);
    expect(storage.remove).toHaveBeenCalledWith(['collateral/letterhead.pdf']);
  });

  it('keeps a collateral item when storage will not remove its file', async () => {
    storage.remove.mockResolvedValueOnce(refused);
    await expect(new BrandService().deleteCollateral('col-1')).rejects.toThrow(/still there/);
    expect(kvStore.get(COLLATERAL)).toHaveLength(1);
  });
});
