/**
 * A ceiling on the size of any single tracked file.
 *
 * WHY THIS EXISTS. `src/assets` once held Figma exports at camera resolution,
 * the largest 31 MB, tracked so that every clone and every CI checkout paid for
 * them. The build never served them: `figmaAssetResolver` prefers a generated
 * `.webp`, then a committed `.webp` / `.avif` / `.jpg` sibling, and only falls
 * through to the original.
 *
 * The originals nothing used were deleted in December 2026, 815 MB of them, and
 * `unused-images.test.ts` stops others being left behind. Their weight stays in
 * git history; removing it there means rewriting history, which is a separate,
 * announced decision (see `docs/STATUS.md`). What this test does is stop the
 * pile growing back: a new export dropped in at full camera resolution fails
 * here rather than being noticed a year later when someone wonders why a clone
 * takes four minutes.
 *
 * HOW TO RESPOND WHEN THIS FAILS. Do not raise the cap. Commit a web-sized
 * sibling next to the original — the resolver picks it up with no code change —
 * or export at a sane resolution in the first place. Nothing in this app renders
 * wider than about 1440 CSS px, so 2200px wide is generous.
 *
 * The cap is deliberately set above the current maximum rather than at it. A
 * ratchet pinned exactly to today's worst offender fails on the next unrelated
 * change and trains people to edit the number, which is how a gate stops being
 * a gate. `quality/baselines/` holds the counters that DO ratchet to the exact
 * number; this is a ceiling, not a counter.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repoRoot = resolve(__dirname, '../..');

/** Nothing tracked may exceed this. See the note above before changing it. */
const MAX_TRACKED_FILE_BYTES = 12 * 1024 * 1024;

/**
 * Anything newly added under these paths gets a tighter cap, because these are
 * the directories where an oversized file is a mistake rather than a legacy.
 */
const WEB_ASSET_DIRS = ['src/assets/', 'public/'];
const MAX_NEW_WEB_ASSET_BYTES = 2 * 1024 * 1024;

/**
 * Files already over the web-asset cap when it was introduced, with the size
 * each had at that moment.
 *
 * **The recorded number is the point.** An earlier version of this list held
 * paths only, which exempted those paths from the cap entirely — any of these
 * 65 files could then have been replaced by something up to the hard ceiling
 * and this test would still have passed. A 2.2 MB export could have grown
 * fourteenfold inside its own exemption, which is the exact regression the
 * file exists to prevent.
 *
 * So each entry is a ceiling for that file, not a licence. A grandfathered file
 * may shrink or stay put; it may not grow. When one drops under the global cap,
 * delete its line — the test says so, because a list that keeps entries it no
 * longer needs stops describing anything.
 */
const GRANDFATHERED: Readonly<Record<string, number>> = {
  'src/assets/61c60b4a45c33d3564e85aaf184ff3f3b9db37f8.png': 10972288,
};

function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, maxBuffer: 64 * 1024 * 1024 })
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
}

function sizeOf(relativePath: string): number {
  try {
    return statSync(join(repoRoot, relativePath)).size;
  } catch {
    return 0; // deleted in the working tree; not this test's business
  }
}

describe('tracked file size', () => {
  const files = trackedFiles();

  it('finds tracked files (guards against the listing silently failing)', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('has no tracked file above the hard ceiling', () => {
    const oversized = files
      .map((f) => ({ file: f, bytes: sizeOf(f) }))
      .filter(({ bytes }) => bytes > MAX_TRACKED_FILE_BYTES)
      .sort((a, b) => b.bytes - a.bytes)
      .map(({ file, bytes }) => `${(bytes / 1024 / 1024).toFixed(1)} MB  ${file}`);

    expect(
      oversized,
      'Commit a web-sized sibling rather than raising the cap — see the note at the top of this file.',
    ).toEqual([]);
  });

  it('has no NEW web asset above the web-asset cap', () => {
    const offenders = files
      .filter((f) => WEB_ASSET_DIRS.some((d) => f.startsWith(d)))
      .filter((f) => !(f in GRANDFATHERED))
      .map((f) => ({ file: f, bytes: sizeOf(f) }))
      .filter(({ bytes }) => bytes > MAX_NEW_WEB_ASSET_BYTES)
      .sort((a, b) => b.bytes - a.bytes)
      .map(({ file, bytes }) => `${(bytes / 1024 / 1024).toFixed(1)} MB  ${file}`);

    expect(
      offenders,
      'A web asset over 2 MB reaches every visitor on the cold path. Export at 2200px or commit a sibling.',
    ).toEqual([]);
  });

  it('has no grandfathered asset that grew past its recorded size', () => {
    const grown = Object.entries(GRANDFATHERED)
      .map(([file, allowed]) => ({ file, allowed, bytes: sizeOf(file) }))
      .filter(({ bytes, allowed }) => bytes > allowed)
      .sort((a, b) => b.bytes - a.bytes)
      .map(
        ({ file, bytes, allowed }) =>
          `${(bytes / 1024 / 1024).toFixed(2)} MB (was ${(allowed / 1024 / 1024).toFixed(2)} MB)  ${file}`,
      );

    expect(
      grown,
      'A grandfathered file is exempt at the size it had, not at any size. Shrink it, or commit a smaller sibling.',
    ).toEqual([]);
  });

  it('has no stale grandfather entry', () => {
    const stale = Object.keys(GRANDFATHERED)
      .filter((file) => {
        const bytes = sizeOf(file);
        return bytes > 0 && bytes <= MAX_NEW_WEB_ASSET_BYTES;
      })
      .map((file) => `${file} is now under the cap — delete its line from GRANDFATHERED`);

    const removed = Object.keys(GRANDFATHERED)
      .filter((file) => sizeOf(file) === 0)
      .map((file) => `${file} no longer exists — delete its line from GRANDFATHERED`);

    expect(
      [...stale, ...removed],
      'The exception list must only ever get shorter. Paying debt down means deleting the line, not leaving it.',
    ).toEqual([]);
  });
});
