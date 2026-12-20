/**
 * Share cards are named with a fingerprint of their picture
 * (`…/about.png?v=053aa6fa9d`).
 *
 * WhatsApp, LinkedIn and Facebook keep a preview's picture under its address.
 * The True North logo (2026-12-12) was drawn onto the cards under the same
 * file names, and WhatsApp went on showing the sail logo from its own copy
 * while the site served the new picture. With the fingerprint in the address,
 * a redrawn card is a new address and the apps fetch it again.
 *
 * This suite fails when a card changes without its fingerprint
 * (`npm run share:versions` fixes it), or when one of the three writers of
 * share tags (the build's prerender, the edge middleware, the SPA) names a
 * card without it.
 */
import { describe, expect, it } from 'vitest';
import shareImageVersions from '../../../shared/brand/share-image-versions.json';
import {
  SHARE_IMAGE_DIR,
  pageShareImage,
  serviceShareImage,
  shareImageUrl,
  versionShareImageUrl,
} from '../shareImages';
import {
  newsletterShareMeta,
  resolveShareImage as edgeResolveShareImage,
  versionShareImageUrl as edgeVersionShareImageUrl,
} from '../../../middleware/share-meta';
// Plain-JS build script modules (no type declarations).
import * as seoStaticData from '../../../../scripts/seo/seo-static-data.mjs';
import * as versionsScript from '../../../../scripts/seo/share-image-versions.mjs';

type Route = Record<string, any>;
const { DEFAULT_OG_IMAGE_PATH, DEFAULT_SITE_URL, createStaticSeoHead, publicSeoRoutes } =
  seoStaticData as unknown as {
    DEFAULT_OG_IMAGE_PATH: string;
    DEFAULT_SITE_URL: string;
    createStaticSeoHead: (route: Route, siteUrl: string) => string;
    publicSeoRoutes: Route[];
  };
const { computeShareImageVersions } = versionsScript as unknown as {
  computeShareImageVersions: () => Record<string, string>;
};

const versions = shareImageVersions as Record<string, string>;

function tag(head: string, key: string) {
  return head.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`))?.[1];
}

describe('share-image-versions.json', () => {
  it('holds the fingerprint of every card as it is now (else run npm run share:versions)', () => {
    expect(versions).toEqual(computeShareImageVersions());
  });

  it('has a different fingerprint for every card', () => {
    const fingerprints = Object.values(versions);
    expect(fingerprints.length).toBeGreaterThan(0);
    expect(new Set(fingerprints).size).toBe(fingerprints.length);
    for (const fingerprint of fingerprints) expect(fingerprint).toMatch(/^[0-9a-f]{10}$/);
  });
});

describe('every page names its card with the fingerprint', () => {
  for (const route of publicSeoRoutes) {
    it(route.path, () => {
      const path = route.ogImage || DEFAULT_OG_IMAGE_PATH;
      const file = path.slice(`${SHARE_IMAGE_DIR}/`.length);
      const expected = `${DEFAULT_SITE_URL}${path}?v=${versions[file]}`;
      const head = createStaticSeoHead(route, DEFAULT_SITE_URL);

      // What WhatsApp reads: the prerendered head.
      expect(tag(head, 'og:image')).toBe(expected);
      expect(tag(head, 'og:image:secure_url')).toBe(expected);
      expect(tag(head, 'twitter:image')).toBe(expected);

      // What the SPA writes once it has loaded: the same address.
      const app =
        route.schema === 'service'
          ? serviceShareImage(route.path.slice(1))
          : (pageShareImage(route.path) ?? shareImageUrl(DEFAULT_OG_IMAGE_PATH));
      expect(app).toBe(expected);
    });
  }
});

describe('the edge middleware', () => {
  it('names the newsletter card and the default card with their fingerprints', () => {
    const meta = newsletterShareMeta({ slug: 'december-2026', title: 'December' });
    expect(meta?.image.url).toBe(
      `${DEFAULT_SITE_URL}${SHARE_IMAGE_DIR}/newsletter.png?v=${versions['newsletter.png']}`,
    );
    expect(edgeResolveShareImage(undefined).url).toBe(
      `${DEFAULT_SITE_URL}${DEFAULT_OG_IMAGE_PATH}?v=${versions['navigate-wealth.png']}`,
    );
  });
});

describe('versionShareImageUrl', () => {
  const card = `${DEFAULT_SITE_URL}${SHARE_IMAGE_DIR}/about.png`;

  for (const [writer, version] of [
    ['app', versionShareImageUrl],
    ['edge', (url: string) => edgeVersionShareImageUrl(url)],
  ] as const) {
    it(`(${writer}) adds the fingerprint to a card and leaves anything else alone`, () => {
      expect(version(card)).toBe(`${card}?v=${versions['about.png']}`);
      // Already versioned: not twice.
      expect(version(`${card}?v=abc`)).toBe(`${card}?v=abc`);
      // Not one of our cards.
      expect(version('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
      expect(version(`${DEFAULT_SITE_URL}/brand-assets/navigate-wealth-social.png`)).toBe(
        `${DEFAULT_SITE_URL}/brand-assets/navigate-wealth-social.png`,
      );
      // A card with no fingerprint on record is named as it is.
      expect(version(`${DEFAULT_SITE_URL}${SHARE_IMAGE_DIR}/missing.png`)).toBe(
        `${DEFAULT_SITE_URL}${SHARE_IMAGE_DIR}/missing.png`,
      );
    });
  }
});
