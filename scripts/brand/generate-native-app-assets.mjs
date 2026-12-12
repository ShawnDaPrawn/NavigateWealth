#!/usr/bin/env node
/**
 * Writes the launcher icons and splash screens of the Android and iOS apps
 * (the Capacitor shell — see docs/architecture/mobile-app.md).
 *
 * Run it by hand with `npm run mobile:assets` when the app icon or the splash
 * changes, and commit what it writes. Nothing runs it automatically.
 *
 * NOTHING IS DRAWN HERE. Every pixel comes from artwork already in the repo:
 *
 * - Icon: `public/brand-assets/navigate-wealth-app-icon.svg`, the True North
 *   compass on white, which `npm run brand:assets` also makes the installed
 *   web app's icons from (`public/favicon-*.png`, `public/maskable-icon-*.png`).
 *   So the store app and the installed web app carry one icon.
 * - Splash: the compass for light backgrounds
 *   (`public/brand-assets/navigate-wealth-icon-light.svg`) on the paper
 *   colour the app's own first screen uses (`--nw-paper`), so the splash hands
 *   over to the Log in screen without a colour jump.
 *
 * Android's adaptive icon is two layers that the launcher masks and moves
 * against each other. Only the middle two thirds of each layer is ever
 * visible, so the app icon is split, not redrawn: its background rectangle
 * becomes the background layer at full size, and its mark becomes the
 * foreground layer scaled to two thirds about the centre. The visible window
 * therefore shows the icon exactly as the installed web app does.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const androidRes = path.join(root, 'android/app/src/main/res');
const iosAssets = path.join(root, 'ios/App/App/Assets.xcassets');

/** `--nw-paper` in src/site/styles/navigator.css. */
const PAPER = '#f6f4ef';
/** The app icon's background: what shows if a layer has no pixel. */
const ICON_FALLBACK = '#ffffff';
const APP_ICON = 'public/brand-assets/navigate-wealth-app-icon.svg';
/** Adaptive icon: the launcher shows 72 of each layer's 108 units. */
const ADAPTIVE_VISIBLE = 72 / 108;

const DENSITIES = [
  { name: 'mdpi', scale: 1 },
  { name: 'hdpi', scale: 1.5 },
  { name: 'xhdpi', scale: 2 },
  { name: 'xxhdpi', scale: 3 },
  { name: 'xxxhdpi', scale: 4 },
];

/** Portrait splash sizes Capacitor's Android template ships, by density. */
const ANDROID_SPLASH = {
  mdpi: [320, 480],
  hdpi: [480, 800],
  xhdpi: [720, 1280],
  xxhdpi: [960, 1600],
  xxxhdpi: [1280, 1920],
};

function must(match, what) {
  if (!match) throw new Error(`${APP_ICON}: could not find ${what}`);
  return match[0];
}

async function readIconParts() {
  const svg = await fs.readFile(path.join(root, APP_ICON), 'utf8');
  const open = must(svg.match(/<svg[^>]*>/), 'the <svg> tag');
  const defs = svg.match(/<defs>[\s\S]*?<\/defs>/)?.[0] ?? '';
  const rects = svg.match(/<rect[^>]*\/>/g);
  if (!rects || rects.length === 0) throw new Error(`${APP_ICON}: no background <rect>`);
  const mark = must(svg.match(/<g[\s\S]*<\/g>/), 'the mark <g>');
  return { svg, open, defs, rects, mark };
}

function png(svgText, size) {
  // A high density keeps the trace sharp when the 1024-unit artwork is drawn
  // straight to its final size, rather than rendered once and scaled.
  return sharp(Buffer.from(svgText), { density: 72 * Math.max(1, size / 256) })
    .resize(size, size)
    .png({ compressionLevel: 9 });
}

async function write(file, pipeline) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await pipeline.toFile(file);
  console.log(path.relative(root, file));
}

async function androidIcons({ svg, open, defs, rects, mark }) {
  const background = `${open}${defs}${rects.join('')}</svg>`;
  const inset = (1024 * (1 - ADAPTIVE_VISIBLE)) / 2;
  const foreground =
    `${open}${defs}<g transform="translate(${inset} ${inset}) scale(${ADAPTIVE_VISIBLE})">` +
    `${mark}</g></svg>`;

  for (const { name, scale } of DENSITIES) {
    const dir = path.join(androidRes, `mipmap-${name}`);
    const layer = Math.round(108 * scale);
    const legacy = Math.round(48 * scale);

    await write(path.join(dir, 'ic_launcher_background.png'), png(background, layer));
    await write(path.join(dir, 'ic_launcher_foreground.png'), png(foreground, layer));

    // Before Android 8 there are no layers: the launcher shows these as they
    // are, so each carries its own shape.
    const rounded = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${legacy}" height="${legacy}">` +
        `<rect width="${legacy}" height="${legacy}" rx="${legacy * 0.18}" /></svg>`,
    );
    const circle = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${legacy}" height="${legacy}">` +
        `<circle cx="${legacy / 2}" cy="${legacy / 2}" r="${legacy / 2}" /></svg>`,
    );
    const flat = await png(svg, legacy).toBuffer();
    await write(
      path.join(dir, 'ic_launcher.png'),
      sharp(flat)
        .composite([{ input: rounded, blend: 'dest-in' }])
        .png({ compressionLevel: 9 }),
    );
    await write(
      path.join(dir, 'ic_launcher_round.png'),
      sharp(flat)
        .composite([{ input: circle, blend: 'dest-in' }])
        .png({ compressionLevel: 9 }),
    );
  }
}

async function iosIcon({ svg }) {
  // The App Store rejects an icon with an alpha channel; iOS rounds the
  // corners itself.
  await write(
    path.join(iosAssets, 'AppIcon.appiconset/AppIcon-512@2x.png'),
    png(svg, 1024).flatten({ background: ICON_FALLBACK }),
  );
}

async function splash(width, height) {
  const markSvg = await fs.readFile(
    path.join(root, 'public/brand-assets/navigate-wealth-icon-light.svg'),
  );
  // The compass is a little taller than wide. A quarter of the shorter side
  // keeps it clear of the edges on the narrowest portrait and the shortest
  // landscape canvas.
  const markHeight = Math.round(Math.min(width, height) * 0.25);
  const mark = await sharp(markSvg, { density: 72 * Math.max(1, markHeight / 400) })
    .resize({ height: markHeight })
    .png()
    .toBuffer();
  return sharp({ create: { width, height, channels: 3, background: PAPER } })
    .composite([{ input: mark, gravity: 'centre' }])
    .png({ compressionLevel: 9 });
}

async function splashes() {
  for (const [density, [short, long]] of Object.entries(ANDROID_SPLASH)) {
    await write(
      path.join(androidRes, `drawable-port-${density}/splash.png`),
      await splash(short, long),
    );
    await write(
      path.join(androidRes, `drawable-land-${density}/splash.png`),
      await splash(long, short),
    );
  }
  await write(path.join(androidRes, 'drawable/splash.png'), await splash(480, 320));

  // One square image for every iPhone and iPad; the launch storyboard fills
  // the screen with it and crops what does not fit.
  const ios = await (await splash(2732, 2732)).toBuffer();
  for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
    await write(path.join(iosAssets, 'Splash.imageset', name), sharp(ios));
  }
}

const icon = await readIconParts();
await androidIcons(icon);
await iosIcon(icon);
await splashes();
