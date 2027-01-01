// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { BRAND_LOGO } from '@/shared/brand/brandLogo';
import { cardImage } from '../cardImage';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function drawing() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.innerHTML = '<path d="M0 0h8v8H0z" />';
  const create = vi.fn((_blob: Blob) => 'blob:contact');
  const revoke = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
  const decode = vi.fn(async () => {});
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      decode = decode;
    },
  );
  const ctx = { drawImage: vi.fn(), fillText: vi.fn(), fillRect: vi.fn() };
  const context = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  const png = new Blob(['card'], { type: 'image/png' });
  const encode = vi
    .spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation((done) => done(png));
  return { svg, create, revoke, decode, ctx, context, encode, png };
}

it('pairs a snapshot of the original QR code with its name even when edited during export', async () => {
  const { svg, create, revoke, ctx, encode, png } = drawing();
  const exporting = cardImage(svg, 'Cedar Example', 'Adviser');
  svg.replaceChildren();
  expect(await exporting).toBe(png);

  const source = create.mock.calls[0][0];
  expect(source.type).toBe('image/svg+xml');
  const reader = new FileReader();
  const contents = new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
  });
  reader.readAsText(source);
  expect(await contents).toContain('M0 0h8v8H0z');
  expect(ctx.drawImage.mock.calls.map(([image]) => image.src)).toEqual([
    BRAND_LOGO.png.dark,
    'blob:contact',
  ]);
  expect(ctx.fillText.mock.calls.map(([text]) => text)).toEqual([
    'Cedar Example',
    'Adviser',
    'Scan to save contact',
  ]);
  expect(encode.mock.contexts[0]).toMatchObject({ width: 1200, height: 1600 });
  expect(encode).toHaveBeenCalledWith(expect.any(Function), 'image/png');
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:contact');
});

it.each([
  ['Cedar', ''],
  ['', 'contact@example.invalid'],
])('omits empty contact lines for "%s" and "%s"', async (name, title) => {
  const { svg, ctx } = drawing();
  await cardImage(svg, name, title);
  expect(ctx.fillText.mock.calls.map(([text]) => text)).toEqual([
    name || title,
    'Scan to save contact',
  ]);
});

it('releases the contact URL and does not export an incomplete image when artwork fails', async () => {
  const { svg, decode, revoke, encode } = drawing();
  decode.mockRejectedValueOnce(new Error('Invalid artwork'));
  await expect(cardImage(svg, '', '')).rejects.toThrow('Invalid artwork');
  expect(encode).not.toHaveBeenCalled();
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:contact');
});

it('releases the contact URL if the browser cannot create or encode the image', async () => {
  const { svg, context, encode, revoke } = drawing();
  context.mockReturnValueOnce(null);
  await expect(cardImage(svg, '', '')).rejects.toThrow('Canvas unavailable');
  expect(encode).not.toHaveBeenCalled();
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:contact');

  revoke.mockClear();
  encode.mockImplementationOnce((done) => done(null));
  await expect(cardImage(svg, '', '')).rejects.toThrow('Image unavailable');
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:contact');
});
