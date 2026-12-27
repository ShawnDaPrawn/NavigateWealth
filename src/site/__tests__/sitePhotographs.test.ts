/**
 * The website shows the photographs made for it, not stock ones.
 * ==============================================================
 *
 * The service pages and cards moved to generated South African photographs in
 * December 2026, but the stock photographs they replaced stayed on Individuals,
 * Businesses, Advisers and Why Us, and in the picture shown when a service page
 * is shared. The owner asked for the custom ones instead.
 *
 * servicePageImages.test.ts and serviceCardImages.test.ts guard the services'
 * own data; this covers the rest of the redesigned site and the link previews.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
// Plain-JS build script module (no type declarations).
import * as shareImages from '../../../scripts/seo/generate-share-images.mjs';

const { SHARE_CARDS } = shareImages as unknown as {
  SHARE_CARDS: Array<{ file: string; photo?: string }>;
};

const SITE_DIR = resolve(__dirname, '..');

/** The generated series, the header menus' own pictures and the founder's portrait. */
const MADE_FOR_THE_SITE =
  /^(?:(?:service|card|calc)-[a-z0-9-]+|(?:services|solutions|company)-menu-card|founder-shawn-francisco)$/;

/** The South African flag beside the hero's badge: a picture, but not a photograph. */
const FLAG = '543ae964645db88228743731ee3eebbbc2e3686e';

const sources = readdirSync(SITE_DIR, { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.tsx?$/.test(name) && !name.includes('__tests__'))
  .map((name) => ({
    name: relative(SITE_DIR, join(SITE_DIR, name)),
    text: readFileSync(join(SITE_DIR, name), 'utf8'),
  }));

/** Every image key written in the site's own source: `imageKey: '…'`, `PHOTO_KEY = '…'`. */
const named = sources.flatMap(({ name, text }) =>
  [
    ...text.matchAll(
      /(?:imageKey|(?:PHOTO|IMAGE)_KEY|getOptimizedFallbackUrl)[=:(\s{]{1,5}['"]([^'"]+)['"]/g,
    ),
  ].map((match) => ({ name, key: match[1] })),
);

describe('site photographs', () => {
  it('finds the photographs the pages name', () => {
    const pages = named.map(({ name }) => name).filter((name) => name.startsWith('pages/'));
    expect(new Set(pages)).toEqual(
      new Set([
        'pages/NavigatorForAdvisersPage.tsx',
        'pages/NavigatorForBusinessesPage.tsx',
        'pages/NavigatorForIndividualsPage.tsx',
        'pages/NavigatorWhyUsPage.tsx',
      ]),
    );
  });

  it('every page shows a photograph made for the site', () => {
    expect(named.filter(({ key }) => !MADE_FOR_THE_SITE.test(key))).toEqual([]);
  });

  it('no page imports a stock export', () => {
    const imports = sources.flatMap(({ name, text }) =>
      [...text.matchAll(/figma:asset\/([0-9a-f]+)/g)].map((match) => ({ name, hash: match[1] })),
    );
    expect(imports.filter(({ hash }) => hash !== FLAG)).toEqual([]);
  });

  it('every link preview with a photograph uses one made for the site', () => {
    const photos = SHARE_CARDS.filter((card) => card.photo);
    expect(photos.length).toBeGreaterThanOrEqual(15);
    expect(photos.filter((card) => !MADE_FOR_THE_SITE.test(card.photo!))).toEqual([]);
  });
});
