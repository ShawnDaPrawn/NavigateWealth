/**
 * Every tracked image must be used by something.
 *
 * WHY THIS EXISTS. Until December 2026 `src/assets` held 128 image files that
 * no page showed: the camera-resolution originals of photographs the site had
 * stopped using, 815 MB of them, downloaded by every clone and every CI run.
 * Nothing failed, because an unused file breaks nothing. They were removed
 * (git history still has them) and this test keeps them from piling up again.
 *
 * It checks both halves of the picture pipeline:
 *   1. every image under `src/assets` is named by code, or is the source of a
 *      picture in the manifest that `scripts/brand/optimize-images.mjs` writes;
 *   2. every file under `public/img/optimized` is listed in its manifest, and
 *      every picture in that manifest is asked for by code. Those files are
 *      copied into the site as they are, so an unused one is also deployed.
 *
 * WHEN THIS FAILS, delete the file it names, or use it. If the last page that
 * showed a picture has just gone, its original and its variants go with it:
 * remove both, then its entry in the manifest and in the script.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join, parse, resolve } from 'node:path';

const repoRoot = resolve(__dirname, '../..');
const VARIANTS_DIR = 'public/img/optimized/';
const MANIFEST = `${VARIANTS_DIR}manifest.json`;
const IMAGE = /\.(png|jpe?g|webp|avif|gif|svg)$/i;

/** Lists of files are not uses of them. */
const NOT_A_USE = new Set([MANIFEST, 'src/__tests__/tracked-file-size.test.ts']);

const tracked = execFileSync('git', ['ls-files', '-z'], {
  cwd: repoRoot,
  maxBuffer: 64 * 1024 * 1024,
})
  .toString('utf8')
  .split('\0')
  .filter(Boolean);

const code = tracked
  .filter((file) => /^(src|scripts|middleware\.ts|index\.html|templates|capacitor)/.test(file))
  .filter((file) => /\.(tsx?|mjs|cjs|js|css|html)$/.test(file) && !NOT_A_USE.has(file))
  .map((file) => {
    try {
      return readFileSync(join(repoRoot, file), 'utf8');
    } catch {
      return ''; // deleted in the working tree
    }
  })
  .join('\n');

const originals = tracked.filter((file) => file.startsWith('src/assets/') && IMAGE.test(file));
const variants = tracked.filter((file) => file.startsWith(VARIANTS_DIR) && IMAGE.test(file));
const manifest = JSON.parse(readFileSync(join(repoRoot, MANIFEST), 'utf8')) as {
  images: { key: string; source: string; outputs: { path: string }[] }[];
};

/** A Figma export is named by its hash alone, and either sibling may be served. */
function isNamed(file: string): boolean {
  const { name } = parse(file);
  return code.includes(/^[0-9a-f]{40}$/.test(name) ? name : basename(file));
}

/** `imageKey="x"`, `'x'`, or a URL that starts with the key and a width. */
function isAskedFor(key: string): boolean {
  return new RegExp(`['"\`/]${key}(['"\`]|-\\d)`).test(code);
}

describe('unused images', () => {
  it('reads the images and the code (so a broken scan cannot pass)', () => {
    expect(originals.length).toBeGreaterThan(50);
    expect(variants.length).toBeGreaterThan(500);
    expect(manifest.images.length).toBeGreaterThan(50);
    expect(code.length).toBeGreaterThan(5_000_000);
  });

  it('has no original in src/assets that nothing names', () => {
    const sources = new Set(manifest.images.map((image) => image.source));
    const unused = originals.filter((file) => !sources.has(file) && !isNamed(file));

    expect(unused, 'Delete these, or use them. See the note at the top of this file.').toEqual([]);
  });

  it('has no optimised variant that the manifest does not list', () => {
    const listed = new Set(manifest.images.flatMap((image) => image.outputs.map((o) => o.path)));

    expect(
      variants.filter((file) => !listed.has(file)),
      'These ship with the site and nothing asks for them. Delete them.',
    ).toEqual([]);
  });

  it('has no picture in the manifest that no page asks for', () => {
    // A calculator's key is built from its id (`src/site/sections/calculatorPhotos.ts`).
    const calculatorKey = (key: string) =>
      key.startsWith('calc-') && code.includes(`'${key.slice('calc-'.length)}'`);
    const unused = manifest.images
      .map((image) => image.key)
      .filter((key) => !isAskedFor(key) && !calculatorKey(key));

    expect(
      unused,
      'Remove the picture: its original, its variants, and its entry in optimize-images.mjs.',
    ).toEqual([]);
  });
});
