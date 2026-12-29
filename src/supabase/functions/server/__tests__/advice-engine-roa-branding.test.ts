/** Which of the firm's stored logos a Record of Advice carries. */
import { beforeEach, expect, it, vi } from 'vitest';

const brand = vi.hoisted(() => ({
  getColourPalette: vi.fn(),
  getTypography: vi.fn(),
  getLogos: vi.fn(),
  downloadBrandAsset: vi.fn(),
}));
vi.mock('../brand-service.ts', () => ({
  BrandService: class {
    constructor() {
      Object.assign(this, brand);
    }
  },
}));

import { getRoABrandKit } from '../advice-engine/advice-engine-roa-branding.ts';

const VARIANTS = [
  'dark_logo_only',
  'light_icon_only',
  'dark_combined_2',
  'light_logo_only',
  'light_combined_2',
  'dark_combined_1',
  'light_combined_1',
];
const stored = (variants: string[], format = 'png') =>
  variants.map((variant) => ({ variant, assets: [{ format, storagePath: variant }] }));
/** The variant whose file the document would carry. */
const chosen = async () => {
  const { logo } = await getRoABrandKit();
  return logo && [new TextDecoder().decode(logo.bytes), logo.format];
};

beforeEach(() => {
  vi.resetAllMocks();
  brand.downloadBrandAsset.mockImplementation(async (path: string) =>
    new TextEncoder().encode(path),
  );
});

it('takes the whole logo made for a white page', async () => {
  brand.getLogos.mockResolvedValue(stored(VARIANTS));
  expect(await chosen()).toEqual(['light_combined_1', 'png']);
  brand.getLogos.mockResolvedValue(stored(['light_icon_only', 'light_combined_2'], 'jpeg'));
  expect(await chosen()).toEqual(['light_combined_2', 'jpeg']);
});

it('takes the next one when a file is missing or of a kind it cannot draw', async () => {
  brand.getLogos.mockResolvedValue([
    ...stored(['light_combined_1'], 'svg'),
    ...stored(['light_combined_2', 'light_logo_only']),
  ]);
  brand.downloadBrandAsset.mockImplementation(async (path: string) =>
    path === 'light_combined_2' ? null : new TextEncoder().encode(path),
  );
  expect(await chosen()).toEqual(['light_logo_only', 'png']);
});

it('leaves out a logo that would not be seen on white, and works without the brand settings', async () => {
  brand.getLogos.mockResolvedValue(stored(['dark_combined_1', 'dark_logo_only']));
  expect(await chosen()).toBeUndefined();
  for (const read of [brand.getLogos, brand.getColourPalette, brand.getTypography]) {
    read.mockRejectedValue(new Error('storage is down'));
  }
  expect(await getRoABrandKit()).toMatchObject({ entityName: 'Navigate Wealth' });
});
