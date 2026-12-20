#!/usr/bin/env node
/**
 * Fingerprints the share images (public/brand-assets/share/*.png) into
 * src/shared/brand/share-image-versions.json.
 *
 * WHY
 * ---
 * WhatsApp, LinkedIn and Facebook keep a link preview's picture under its
 * address. The True North logo (2026-12-12) was drawn onto the cards under
 * the same file names, so WhatsApp went on showing the sail logo from its
 * own copy while the site served the new one. Every share tag now names its
 * card with `?v=<fingerprint>`, so a redrawn picture is a new address and
 * the apps fetch it again.
 *
 * The build (scripts/seo/seo-static-data.mjs), the edge middleware's port
 * (src/middleware/share-meta.ts) and the SPA (src/components/seo/shareImages.ts)
 * all read the JSON this writes.
 *
 * Re-run it after a card changes; generate-share-images.mjs and
 * scripts/brand/swap-share-image-logo.mjs run it themselves.
 * src/components/seo/__tests__/shareImageVersions.test.ts fails while the
 * JSON is out of date.
 *
 *   npm run share:versions
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const SHARE_IMAGE_FOLDER = path.join(root, 'public/brand-assets/share');
export const SHARE_IMAGE_VERSIONS_FILE = path.join(
  root,
  'src/shared/brand/share-image-versions.json',
);

/** The first 10 hex characters of the picture's SHA-256. */
export function shareImageFingerprint(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 10);
}

/** `{ "<file>.png": "<fingerprint>" }` for every card, by file name. */
export function computeShareImageVersions(folder = SHARE_IMAGE_FOLDER) {
  return Object.fromEntries(
    fs
      .readdirSync(folder)
      .filter((file) => file.endsWith('.png'))
      .sort()
      .map((file) => [file, shareImageFingerprint(fs.readFileSync(path.join(folder, file)))]),
  );
}

export function writeShareImageVersions() {
  const versions = computeShareImageVersions();
  fs.writeFileSync(SHARE_IMAGE_VERSIONS_FILE, `${JSON.stringify(versions, null, 2)}\n`);
  return versions;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const versions = writeShareImageVersions();
  console.log(`${Object.keys(versions).length} share images fingerprinted`);
}
