#!/usr/bin/env node
/**
 * Exports the web-ready logo files from the True North brand pack
 * (`brand-source/true-north-2026-12/`, supplied December 2026) into
 * `public/brand-assets/` and `public/`. Run it by hand with
 * `npm run brand:assets` when the pack changes, then `npm run mobile:assets`,
 * and commit what both write. Nothing runs it automatically.
 *
 * NOTHING IS DRAWN HERE. Every shape is the pack's own vector master; this
 * only crops, names and rasterises it:
 *
 * - The masters carry 24 units of clear space on every side. The web copies
 *   are cropped to the artwork, so a CSS height is the logo's height and two
 *   placements line up; layouts add their own clear space.
 * - Names say what a file is and where it goes (`-light` = for light
 *   backgrounds, `-dark` = for dark ones). `src/config/brandLogo.ts` lists
 *   them with their proportions, and every page, PDF and email takes them
 *   from there.
 * - PNG copies exist for what cannot draw SVG: jsPDF, pdf-lib, html2canvas,
 *   mail clients and the server's PDFs.
 * - The app icon (`navigate-wealth-app-icon.svg`) is the pack's icon on
 *   white, the treatment of the pack's own apple-touch and Android icons. The
 *   favicons, the installed web app's icons and the native apps' icons
 *   (scripts/brand/generate-native-app-assets.mjs) are all made from it.
 * - The browser-tab favicon (`favicon.svg`) is the pack's micro icon, drawn
 *   for small sizes, and turns its navy white on a dark browser.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pack = path.join(root, 'brand-source/true-north-2026-12');
const masters = path.join(pack, '01-vector-masters');
const out = path.join(root, 'public/brand-assets');

const NAVY = '#0D1626';
const WHITE = '#FFFFFF';

async function write(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
  console.log(path.relative(root, file));
}

/** The artwork's bounds in the master's own units, read off a 4x render. */
async function artworkBounds(svg) {
  const scale = 4;
  const { data, info } = await sharp(Buffer.from(svg), { density: 72 * scale })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let minX = info.width;
  let minY = info.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const round = (v) => Math.round(v * 100) / 100;
  return {
    x: round(minX / scale),
    y: round(minY / scale),
    w: round((maxX + 1 - minX) / scale),
    h: round((maxY + 1 - minY) / scale),
  };
}

/** The master with its viewBox cropped to the artwork, and a title of our own. */
async function cropped(file, title) {
  const svg = await fs.readFile(file, 'utf8');
  const b = await artworkBounds(svg);
  const body = svg
    .replace(/<svg[^>]*>/, '')
    .replace(/<title>[\s\S]*?<\/title>/, '')
    .replace(/<\/svg>\s*$/, '');
  const text =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${b.w}" height="${b.h}" ` +
    `viewBox="${b.x} ${b.y} ${b.w} ${b.h}" role="img"><title>${title}</title>${body}</svg>\n`;
  return { svg: text, width: b.w, height: b.h };
}

async function rasterise(svg, height) {
  const meta = await sharp(Buffer.from(svg)).metadata();
  const density = 72 * (height / meta.height) * 1.0001;
  return sharp(Buffer.from(svg), { density })
    .resize({ height })
    .png({ compressionLevel: 9, palette: false })
    .toBuffer();
}

const LOGOS = [
  // [master, our name, PNG height]
  ['combined-horizontal', 'navigate-wealth-logo', 240],
  ['combined-stacked', 'navigate-wealth-logo-stacked', 480],
  ['wordmark', 'navigate-wealth-wordmark', 240],
  ['icon', 'navigate-wealth-icon', 512],
  ['icon-micro', 'navigate-wealth-icon-micro', 0],
];

const aspects = {};
for (const [master, name, pngHeight] of LOGOS) {
  for (const [variant, suffix] of [
    ['color-on-light', 'light'],
    ['color-on-dark', 'dark'],
  ]) {
    const art = await cropped(
      path.join(masters, variant, `${master}.svg`),
      `Navigate Wealth ${master.replace('combined-', '')} for ${suffix} backgrounds`,
    );
    aspects[name] = Math.round((art.width / art.height) * 10000) / 10000;
    await write(path.join(out, `${name}-${suffix}.svg`), art.svg);
    if (pngHeight) {
      await write(path.join(out, `${name}-${suffix}.png`), await rasterise(art.svg, pngHeight));
    }
  }
}

for (const [variant, suffix] of [
  ['mono-black', 'black'],
  ['mono-white', 'white'],
]) {
  const art = await cropped(
    path.join(masters, variant, 'combined-horizontal.svg'),
    `Navigate Wealth logo, one colour (${suffix})`,
  );
  await write(path.join(out, `navigate-wealth-logo-mono-${suffix}.svg`), art.svg);
}

// The email signature's logos, at 120px high (3x its largest offered size).
for (const suffix of ['light', 'dark']) {
  const svg = await fs.readFile(path.join(out, `navigate-wealth-logo-${suffix}.svg`), 'utf8');
  await write(
    path.join(out, `email-signature/navigate-wealth-logo-${suffix}.png`),
    await rasterise(svg, 120),
  );
}

// ── App icon: the pack's icon on white ───────────────────────────────────────
// Its structure is read by generate-native-app-assets.mjs: one background
// <rect/> and one mark <g>…</g>.
const iconMaster = await fs.readFile(path.join(masters, 'color-on-light/icon.svg'), 'utf8');
const iconBody = iconMaster
  .replace(/<svg[^>]*>/, '')
  .replace(/<title>[\s\S]*?<\/title>/, '')
  .replace(/<\/svg>\s*$/, '');
// The icon's 128 units, scaled so its ring spans about 62% of the tile, as in
// the pack's apple-touch and Android icons.
const ICON_SCALE = 6;
const ICON_OFFSET = (1024 - 128 * ICON_SCALE) / 2;
const appIcon =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="Navigate Wealth">` +
  `<rect width="1024" height="1024" fill="${WHITE}"/>` +
  `<g transform="translate(${ICON_OFFSET} ${ICON_OFFSET}) scale(${ICON_SCALE})">${iconBody}</g></svg>\n`;
await write(path.join(out, 'navigate-wealth-app-icon.svg'), appIcon);

async function iconPng(size, { maskable = false } = {}) {
  // A maskable icon may be cut to a circle of 80% of its side: the mark is
  // shrunk into that safe zone.
  let svg = appIcon;
  if (maskable) {
    const s = ICON_SCALE * 0.8;
    const o = (1024 - 128 * s) / 2;
    svg = appIcon.replace(/translate\([^)]*\) scale\([^)]*\)/, `translate(${o} ${o}) scale(${s})`);
  }
  return sharp(Buffer.from(svg), { density: 72 * Math.max(1, size / 256) })
    .resize(size, size)
    .flatten({ background: WHITE })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

await write(path.join(root, 'public/favicon-32x32.png'), await iconPng(32));
await write(path.join(root, 'public/favicon-192x192.png'), await iconPng(192));
await write(path.join(root, 'public/favicon-512x512.png'), await iconPng(512));
await write(path.join(root, 'public/apple-touch-icon.png'), await iconPng(180));
await write(
  path.join(root, 'public/maskable-icon-192x192.png'),
  await iconPng(192, { maskable: true }),
);
await write(
  path.join(root, 'public/maskable-icon-512x512.png'),
  await iconPng(512, { maskable: true }),
);

// ── Browser-tab favicon: the micro icon, navy, white on a dark browser ───────
const micro = await fs.readFile(path.join(masters, 'color-on-light/icon-micro.svg'), 'utf8');
const microBody = micro
  .replace(/<svg[^>]*>/, '')
  .replace(/<title>[\s\S]*?<\/title>/, '')
  .replace(/<\/svg>\s*$/, '')
  .replace(`fill="${NAVY}"`, `class="ring" fill="${NAVY}"`);
const favicon =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="8 8 112 112" role="img" aria-label="Navigate Wealth">` +
  `<style>@media (prefers-color-scheme: dark){.ring{fill:${WHITE}}}</style>${microBody}</svg>\n`;
await write(path.join(root, 'public/favicon.svg'), favicon);

// ── Organisation logo for search engines (structured data) ───────────────────
await write(
  path.join(out, 'navigate-wealth-social.png'),
  await fs.readFile(path.join(pack, '04-social/instagram/color-on-light/profile-1080x1080.png')),
);

// ── PNG for the Edge Function's PDFs (e-sign certificate and others) ──────────
// Inlined as base64 so a PDF needs no storage or network read to draw it.
// 96px high and palette-encoded: sharp at the 5–7mm the PDFs print it, and
// small, because every byte counts against the Edge Function's deploy guard
// (src/__tests__/edge-function-payload.test.ts).
{
  const lines = [
    '/**',
    ' * The Navigate Wealth logo as base64 PNG, for PDFs the Edge Function draws.',
    ' * GENERATED by scripts/brand/build-brand-assets.mjs from the True North pack:',
    ' * do not edit by hand. No imports, so Vite and Deno both load it.',
    ' */',
  ];
  for (const suffix of ['light', 'dark']) {
    const svg = await fs.readFile(path.join(out, `navigate-wealth-logo-${suffix}.svg`), 'utf8');
    const buf = await sharp(await rasterise(svg, 96))
      .png({ palette: true, colours: 64, effort: 10, compressionLevel: 9 })
      .toBuffer();
    const meta = await sharp(buf).metadata();
    const name = suffix === 'light' ? 'BRAND_LOGO_LIGHT_PNG' : 'BRAND_LOGO_DARK_PNG';
    lines.push(
      '',
      `/** The horizontal logo for ${suffix} backgrounds, ${meta.width} × ${meta.height} px. */`,
      `export const ${name} = {`,
      `  width: ${meta.width},`,
      `  height: ${meta.height},`,
      `  base64:`,
      `    '${buf.toString('base64')}',`,
      `} as const;`,
    );
  }
  // The dark logo flattened onto the ink, RGB with no alpha and not
  // interlaced: a hand-written PDF can carry its IDAT data as it is
  // (FlateDecode with the PNG predictor), which an alpha channel would break.
  {
    const svg = await fs.readFile(path.join(out, 'navigate-wealth-logo-dark.svg'), 'utf8');
    const buf = await sharp(await rasterise(svg, 96))
      .flatten({ background: NAVY })
      .removeAlpha()
      .png({ palette: false, progressive: false, compressionLevel: 9 })
      .toBuffer();
    const meta = await sharp(buf).metadata();
    lines.push(
      '',
      `/**`,
      ` * The logo for dark backgrounds flattened onto the ink (#0D1626), RGB, no`,
      ` * alpha, ${meta.width} × ${meta.height} px: for PDFs written by hand, which embed the PNG data as it is.`,
      ` */`,
      `export const BRAND_LOGO_ON_INK_PNG = {`,
      `  width: ${meta.width},`,
      `  height: ${meta.height},`,
      `  base64:`,
      `    '${buf.toString('base64')}',`,
      `} as const;`,
    );
  }
  await write(path.join(root, 'src/shared/brand/brandLogoPng.ts'), lines.join('\n') + '\n');
}

console.log('\naspects (width ÷ height):', JSON.stringify(aspects, null, 2));
