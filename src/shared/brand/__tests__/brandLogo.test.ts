// @vitest-environment node
/**
 * The logo is one identity everywhere (True North, December 2026). These tests
 * hold the shared module to the files on disk, and refuse the retired logo
 * files anywhere a page, document, email or template could draw them.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  BRAND_APP_ICON,
  BRAND_ICON,
  BRAND_LOGO,
  BRAND_LOGO_MONO,
  BRAND_LOGO_STACKED,
  BRAND_WORDMARK,
  brandAssetUrl,
  brandLogoWidth,
} from '../brandLogo';
import { BRAND_LOGO_DARK_PNG, BRAND_LOGO_LIGHT_PNG, BRAND_LOGO_ON_INK_PNG } from '../brandLogoPng';

const ROOT = path.resolve(__dirname, '../../../..');
const publicFile = (p: string) => path.join(ROOT, 'public', p);

function viewBoxAspect(file: string): number {
  const svg = fs.readFileSync(file, 'utf8');
  const box = svg
    .match(/viewBox="([\d.\s-]+)"/)![1]
    .trim()
    .split(/\s+/)
    .map(Number);
  return box[2] / box[3];
}

function pngSize(base64: string) {
  const bytes = Buffer.from(base64, 'base64');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), colourType: bytes[25] };
}

describe('the brand module', () => {
  const artworks = { BRAND_LOGO, BRAND_LOGO_STACKED, BRAND_WORDMARK, BRAND_ICON };

  it.each(Object.entries(artworks))(
    '%s: every file exists, at the stated proportions',
    (_, art) => {
      for (const tone of ['light', 'dark'] as const) {
        expect(fs.existsSync(publicFile(art.svg[tone])), art.svg[tone]).toBe(true);
        expect(fs.existsSync(publicFile(art.png[tone])), art.png[tone]).toBe(true);
        expect(viewBoxAspect(publicFile(art.svg[tone]))).toBeCloseTo(art.aspect, 3);
      }
    },
  );

  it('serves the one-colour logos and the app icon', () => {
    expect(fs.existsSync(publicFile(BRAND_LOGO_MONO.black))).toBe(true);
    expect(fs.existsSync(publicFile(BRAND_LOGO_MONO.white))).toBe(true);
    expect(fs.existsSync(publicFile(BRAND_APP_ICON))).toBe(true);
  });

  it('works out widths from heights', () => {
    expect(brandLogoWidth(24)).toBeCloseTo(195.95, 1);
    expect(brandLogoWidth(10, BRAND_ICON)).toBeCloseTo(8.89, 2);
  });

  it('leaves a path alone outside a web page', () => {
    expect(brandAssetUrl(BRAND_LOGO.svg.light)).toMatch(/^(https?:\/\/[^/]+)?\/brand-assets\//);
  });

  it('inlines PNGs for the Edge Function at the logo proportions', () => {
    for (const png of [BRAND_LOGO_LIGHT_PNG, BRAND_LOGO_DARK_PNG, BRAND_LOGO_ON_INK_PNG]) {
      const size = pngSize(png.base64);
      expect(size).toMatchObject({ width: png.width, height: png.height });
      expect(png.width / png.height).toBeCloseTo(BRAND_LOGO.aspect, 1);
    }
    // RGBA for drawing over anything; RGB on ink for the hand-written PDF.
    // Palette PNGs (colour type 3) keep their transparency in a tRNS chunk.
    expect(pngSize(BRAND_LOGO_LIGHT_PNG.base64).colourType).toBe(3);
    expect(pngSize(BRAND_LOGO_ON_INK_PNG.base64).colourType).toBe(2);
  });
});

describe('the retired logo', () => {
  /** Files of the sail identity, removed in December 2026. */
  const RETIRED = [
    /navigate-wealth-(primary|reversed|monochrome)(-tagline)?\.(svg|png)/,
    /navigate-wealth-(icon-only|logo-only)-(light|dark|brand)\.(svg|png)/,
    /navigate-wealth-(brand|icon|icon-padded|logo-main|logo-main-v2)\.(svg|png)/,
    /navigate-wealth-(admin-logo-transparent|lockup-horizontal-white|logo-black-purple)\.png/,
    /def9c4d4fdd055d486a64e8df869988fd6a2aca3|8dc2892f50ecc4c5f692fd5ad52639699e2e4656/,
  ];
  const SCAN = [
    'src',
    'templates',
    'scripts/seo',
    'scripts/brand',
    'index.html',
    'public/manifest.json',
  ];
  const TEXT = /\.(tsx?|mjs|cjs|js|css|html|json)$/;

  function files(entry: string): string[] {
    const full = path.join(ROOT, entry);
    if (!fs.existsSync(full)) return [];
    if (fs.statSync(full).isFile()) return [full];
    return fs
      .readdirSync(full, { withFileTypes: true })
      .filter((d) => d.name !== 'node_modules' && d.name !== '__tests__')
      .flatMap((d) =>
        d.isDirectory()
          ? files(path.join(entry, d.name))
          : TEXT.test(d.name)
            ? [path.join(full, d.name)]
            : [],
      );
  }

  it('is drawn from nowhere', () => {
    const hits: string[] = [];
    for (const file of SCAN.flatMap(files)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const pattern of RETIRED) {
        const match = text.match(pattern);
        if (match) hits.push(`${path.relative(ROOT, file)}: ${match[0]}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('is no longer served', () => {
    const served = fs.readdirSync(path.join(ROOT, 'public/brand-assets'));
    expect(served.filter((name) => RETIRED.some((pattern) => pattern.test(name)))).toEqual([]);
  });
});
