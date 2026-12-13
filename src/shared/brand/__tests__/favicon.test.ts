// @vitest-environment node
/**
 * The browser-tab icon is the compass on no background, drawn heavy enough to
 * read at 16px. Two things made it ugly before (December 2026), and both are
 * held here:
 *
 * - `favicon-32x32.png` was the installed app's icon, a compass at 62% of a
 *   white square, and `index.html` linked the app's 192 and 512 tiles as tab
 *   icons too. A tab showed a small compass in a white box.
 * - `favicon.svg` was the pack's micro icon, whose ring is about one pixel
 *   wide at 16px: an eighteenth of the icon's pixels were solid ink.
 *
 * `scripts/brand/build-brand-assets.mjs` writes these files.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(__dirname, '../../../..');
const publicFile = (name: string) => path.join(ROOT, 'public', name);

/** The icon as a browser draws it in a tab of `size` pixels. */
async function drawn(file: Buffer, size: number) {
  const { data } = await sharp(file, { density: 576 })
    .resize(size, size)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const alpha = (x: number, y: number) => data[(y * size + x) * 4 + 3];
  let solid = 0;
  let minX = size;
  let maxX = -1;
  let minY = size;
  let maxY = -1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (alpha(x, y) >= 250) solid++;
      if (alpha(x, y) > 32) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  const last = size - 1;
  return {
    corners: [alpha(0, 0), alpha(last, 0), alpha(0, last), alpha(last, last)],
    centre: alpha(size / 2, size / 2),
    solidShare: solid / (size * size),
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/** The PNG images inside an ICO file, by their stated size. */
function icoImages(file: Buffer) {
  expect(file.readUInt16LE(0)).toBe(0);
  expect(file.readUInt16LE(2)).toBe(1);
  return Array.from({ length: file.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + i * 16;
    const length = file.readUInt32LE(entry + 8);
    const offset = file.readUInt32LE(entry + 12);
    return { size: file.readUInt8(entry), png: file.subarray(offset, offset + length) };
  });
}

describe('the browser-tab icon', () => {
  const svg = fs.readFileSync(publicFile('favicon.svg'));

  it('has no background, as SVG, PNG and ICO', async () => {
    expect(svg.toString()).not.toMatch(/<rect/);
    const images = [
      { name: 'favicon.svg', file: svg, size: 16 },
      {
        name: 'favicon-32x32.png',
        file: fs.readFileSync(publicFile('favicon-32x32.png')),
        size: 32,
      },
      ...icoImages(fs.readFileSync(publicFile('favicon.ico'))).map(({ size, png }) => ({
        name: `favicon.ico ${size}px`,
        file: png,
        size,
      })),
    ];
    for (const { name, file, size } of images) {
      const icon = await drawn(file, size);
      expect(icon.corners, name).toEqual([0, 0, 0, 0]);
      // The ring is open: the compass shows the tab through its middle.
      expect(icon.centre, name).toBeLessThan(250);
    }
  });

  it('fills its square', async () => {
    const icon = await drawn(svg, 32);
    expect(icon.width).toBeGreaterThanOrEqual(30);
    expect(icon.height).toBeGreaterThanOrEqual(31);
  });

  it('is heavy enough to read at 16px', async () => {
    // The pack's micro icon scored 0.055 here; this drawing scores 0.19.
    expect((await drawn(svg, 16)).solidShare).toBeGreaterThan(0.15);
  });

  it('turns light on a dark browser', () => {
    const style = svg.toString().match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
    expect(style).toMatch(/prefers-color-scheme:\s*dark/);
    expect(style).toMatch(/\.ink\{fill:#FFFFFF\}/);
    expect(svg.toString()).toMatch(/class="ink" fill="#0D1626"/);
  });

  it('holds 16, 32 and 48px in favicon.ico', async () => {
    const images = icoImages(fs.readFileSync(publicFile('favicon.ico')));
    expect(images.map((image) => image.size)).toEqual([16, 32, 48]);
    for (const { size, png } of images) {
      expect(await sharp(png).metadata()).toMatchObject({
        format: 'png',
        width: size,
        height: size,
      });
    }
  });
});

describe('index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const links = [...html.matchAll(/<link\b[^>]*>/g)].map((match) => match[0]);
  const href = (link: string) => link.match(/href="%BASE_URL%([^"?]+)/)?.[1];

  it('offers a tab only the icons made for a tab', () => {
    const tabIcons = links.filter((link) => /rel="(shortcut )?icon"/.test(link)).map(href);
    expect(tabIcons).toEqual(['favicon-32x32.png', 'favicon.svg']);
  });

  it('keeps the tile on white for the home screen', () => {
    const touch = links.filter((link) => /rel="apple-touch-icon"/.test(link)).map(href);
    expect(touch).toEqual(['apple-touch-icon.png']);
  });
});
