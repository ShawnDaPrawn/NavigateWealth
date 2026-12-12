/**
 * Generates the Open Graph / social-share image at the exact 1200x630 size
 * social platforms expect (navigate-wealth-social.png is the square profile
 * image, kept for logo and structured-data use). Run it and commit the file:
 *
 *   node ./scripts/seo/generate-og-image.mjs
 *
 * Composition: the True North logo for dark backgrounds (white wordmark,
 * violet needle), from public/brand-assets/navigate-wealth-logo-dark.svg
 * (written by `npm run brand:assets`), centred on the brand ink (#0D1626)
 * with comfortable margins.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const assetsDir = path.resolve('public/brand-assets');
const SOURCE = path.join(assetsDir, 'navigate-wealth-logo-dark.svg');
const OUTPUT = path.join(assetsDir, 'navigate-wealth-og.png');

const WIDTH = 1200;
const HEIGHT = 630;
const BRAND_INK = { r: 13, g: 22, b: 38, alpha: 1 }; // #0D1626
const LOGO_WIDTH = 720; // centred with generous horizontal margins

async function main() {
  const logo = await sharp(fs.readFileSync(SOURCE), { density: 300 })
    .resize({ width: LOGO_WIDTH, kernel: sharp.kernel.lanczos3 })
    .png()
    .toBuffer();

  await sharp({
    create: { width: WIDTH, height: HEIGHT, channels: 4, background: BRAND_INK },
  })
    .composite([{ input: logo, gravity: 'center' }])
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(OUTPUT);

  const size = fs.statSync(OUTPUT).size;
  console.log(`Wrote ${OUTPUT} (${WIDTH}x${HEIGHT}, ${(size / 1024).toFixed(0)} KB)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
