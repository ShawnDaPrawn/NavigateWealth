#!/usr/bin/env node
/**
 * Exports the web-ready logo files from the True North brand pack
 * (`brand-source/true-north-2026-12/`, supplied December 2026) into
 * `public/brand-assets/` and `public/`. Run it by hand with
 * `npm run brand:assets` when the pack changes, then `npm run mobile:assets`,
 * and commit what both write. Nothing runs it automatically.
 *
 * ONE THING IS DRAWN HERE: the browser-tab favicon (see below). Every other
 * shape is the pack's own vector master; this only crops, names and
 * rasterises it:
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
 *   installed web app's icons (`favicon-192x192.png`, `favicon-512x512.png`,
 *   the maskable pair, `apple-touch-icon.png`) and the native apps' icons
 *   (scripts/brand/generate-native-app-assets.mjs) are all made from it. A
 *   home screen needs a tile; a browser tab does not, so none of these is
 *   linked as a tab icon.
 * - The browser-tab favicon (`favicon.svg`, `favicon-32x32.png`,
 *   `favicon.ico`) has no background and fills its square. It is the pack's
 *   compass redrawn at a heavier weight, because the pack's micro icon has a
 *   ring about one pixel wide at 16px: see `faviconCompass` below.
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

// ── Browser-tab favicon: the compass at tab weight, on no background ─────────
/**
 * The compass for 16–48px, in the units of the pack's 128 square.
 *
 * It is the pack's own construction (`compass` in the pack's
 * source/build_identity.py: same centre, same axis, same two arcs and two
 * needles) at a heavier weight. The pack's micro icon has a ring 8 units
 * wide, which is about one pixel in a 16px tab icon and reads as a grey
 * smudge; this ring is 14 units, two solid pixels, and the needles are
 * widened to match. Change the weight here, never in the pack's masters.
 */
const FAVICON = { ring: 44, weight: 14, needleBase: 10, needleHalf: 18, needleTip: 61 };
/** The needle's axis, and how far either side of it each arc of the ring stops. */
const COMPASS_AXIS = -58;
const COMPASS_GAP = 26;
/** Violet on a dark tab: the brand violet is too dark to read there at 16px. */
const VIOLET = '#6D28D9';
const VIOLET_ON_DARK = '#8B5CF6';

function faviconCompass() {
  const { ring, weight, needleBase, needleHalf, needleTip } = FAVICON;
  const n = (value) => String(Math.round(value * 1000) / 1000);
  const rad = (deg) => (deg * Math.PI) / 180;
  const at = (r, deg) => `${n(64 + r * Math.cos(rad(deg)))},${n(64 + r * Math.sin(rad(deg)))}`;
  const outer = ring + weight / 2;
  const inner = ring - weight / 2;
  const arc = (from, to) =>
    `M${at(outer, from)} A${outer},${outer} 0 0 1 ${at(outer, to)} ` +
    `L${at(inner, to)} A${inner},${inner} 0 0 0 ${at(inner, from)} Z`;
  const u = [Math.cos(rad(COMPASS_AXIS)), Math.sin(rad(COMPASS_AXIS))];
  const v = [-u[1], u[0]];
  const needle = (side) =>
    'M' +
    [
      [side * u[0] * needleTip, side * u[1] * needleTip],
      [side * u[0] * needleBase + v[0] * needleHalf, side * u[1] * needleBase + v[1] * needleHalf],
      [side * u[0] * needleBase - v[0] * needleHalf, side * u[1] * needleBase - v[1] * needleHalf],
    ]
      .map(([x, y]) => `${n(64 + x)},${n(64 + y)}`)
      .join(' L') +
    ' Z';
  // The square that holds the ring and both needle tips, with one unit to spare.
  const reach = Math.max(outer, Math.abs(u[0]) * needleTip, Math.abs(u[1]) * needleTip) + 1;
  return {
    viewBox: `${n(64 - reach)} ${n(64 - reach)} ${n(2 * reach)} ${n(2 * reach)}`,
    ink:
      `<path d="${arc(COMPASS_AXIS + COMPASS_GAP, COMPASS_AXIS + 180 - COMPASS_GAP)}"/>` +
      `<path d="${arc(COMPASS_AXIS + 180 + COMPASS_GAP, COMPASS_AXIS + 360 - COMPASS_GAP)}"/>` +
      `<path d="${needle(-1)}"/>`,
    north: `<path class="north" fill="${VIOLET}" d="${needle(1)}"/>`,
  };
}

const tab = faviconCompass();
// Navy and violet on a light browser, white and a lighter violet on a dark
// one. Chromium and Firefox draw this file in a tab whenever it is offered.
await write(
  path.join(root, 'public/favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${tab.viewBox}" role="img" aria-label="Navigate Wealth">` +
    `<style>@media (prefers-color-scheme: dark){.ink{fill:${WHITE}}.north{fill:${VIOLET_ON_DARK}}}</style>` +
    `<g class="ink" fill="${NAVY}">${tab.ink}</g>${tab.north}</svg>\n`,
);

// The same drawing as PNG, for what does not draw an SVG favicon. A PNG
// cannot follow the browser's theme, so these are the light-browser colours.
const tabStatic =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${tab.viewBox}">` +
  `<g fill="${NAVY}">${tab.ink}</g>${tab.north}</svg>`;
const tabPng = (size) =>
  sharp(Buffer.from(tabStatic), { density: 72 * 8 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
await write(path.join(root, 'public/favicon-32x32.png'), await tabPng(32));

// `/favicon.ico` is asked for by name by feed readers, link previews and old
// browsers, whatever the page links. An ICO file is a directory of images;
// each one here is a PNG.
{
  const images = await Promise.all([16, 32, 48].map(async (size) => [size, await tabPng(size)]));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length + 16 * images.length;
  const directory = images.map(([size, png]) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size, 0);
    entry.writeUInt8(size, 1);
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    return entry;
  });
  await write(
    path.join(root, 'public/favicon.ico'),
    Buffer.concat([header, ...directory, ...images.map(([, png]) => png)]),
  );
}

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
