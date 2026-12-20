#!/usr/bin/env node
/**
 * Puts the True North logo on the share images (public/brand-assets/share/),
 * in place of the retired "Navigate Wealth" sans wordmark baked into them.
 *
 * Nine of the cards are hand exports from the Website Redesign canvas and
 * cannot be redrawn, and the rest (scripts/seo/generate-share-images.mjs) are
 * drawn on top of two of them, so the logo is swapped in the pixels: the old
 * wordmark's box (x 70–275, y 547–580 on every 1200×630 card) is refilled
 * column by column from the row just under it, which carries the board's
 * background and its vertical grid lines through, and the logo for dark
 * backgrounds (public/brand-assets/navigate-wealth-logo-dark.svg) is drawn
 * where the wordmark stood.
 *
 * A card is changed only if the old wordmark is still there (its violet
 * "Wealth" sits right of x 170, where the new logo has no violet), so running
 * it twice changes nothing.
 *
 *   node ./scripts/brand/swap-share-image-logo.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { writeShareImageVersions } from '../seo/share-image-versions.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const shareDir = path.join(root, 'public/brand-assets/share');
const logoSvg = await fs.readFile(
  path.join(root, 'public/brand-assets/navigate-wealth-logo-dark.svg'),
);

const BOX = { x0: 70, x1: 276, y0: 547, y1: 581 };
const FILL_ROW = 584;
const LOGO = { left: 75, top: 550, height: 23 };

const logo = await sharp(logoSvg, { density: 600 })
  .resize({ height: LOGO.height, kernel: sharp.kernel.lanczos3 })
  .png()
  .toBuffer();

function hasOldWordmark(data, width) {
  let violet = 0;
  for (let y = 551; y < 576; y++) {
    for (let x = 170; x < 266; x++) {
      const i = (y * width + x) * 3;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (b > 180 && r > 90 && g < 110) violet += 1;
    }
  }
  return violet > 40;
}

let changed = 0;
for (const file of (await fs.readdir(shareDir)).filter((f) => f.endsWith('.png')).sort()) {
  const full = path.join(shareDir, file);
  const { data, info } = await sharp(full)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== 1200 || info.height !== 630) {
    console.log(`skip ${file}: ${info.width}×${info.height}, not a share card`);
    continue;
  }
  if (!hasOldWordmark(data, info.width)) {
    console.log(`skip ${file}: the old wordmark is not there`);
    continue;
  }
  for (let y = BOX.y0; y < BOX.y1; y++) {
    for (let x = BOX.x0; x < BOX.x1; x++) {
      const to = (y * info.width + x) * 3;
      const from = (FILL_ROW * info.width + x) * 3;
      data[to] = data[from];
      data[to + 1] = data[from + 1];
      data[to + 2] = data[from + 2];
    }
  }
  const out = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .composite([{ input: logo, left: LOGO.left, top: LOGO.top }])
    // Palette PNG, as the cards were exported: WhatsApp drops a preview much
    // over 300 KB.
    .png({ palette: true, quality: 92, effort: 10, compressionLevel: 9 })
    .toBuffer();
  await fs.writeFile(full, out);
  changed += 1;
  console.log(`${file}: logo swapped (${Math.round(out.length / 1024)} KB)`);
}
console.log(`${changed} card(s) changed`);
// A redrawn card needs a new address, or WhatsApp keeps its old copy.
if (changed) writeShareImageVersions();
