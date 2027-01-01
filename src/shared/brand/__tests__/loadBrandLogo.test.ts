// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { BRAND_LOGO } from '../brandLogo';
import { loadBrandLogoDataUrl, loadBrandLogoPng } from '../loadBrandLogo';

function drawingSurface() {
  const drawImage = vi.fn();
  const image = {
    src: '',
    crossOrigin: '',
    naturalWidth: 980,
    naturalHeight: 120,
    onerror: vi.fn(),
    onload: vi.fn(),
  };
  vi.stubGlobal(
    'Image',
    class {
      constructor() {
        return image;
      }
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  const read = vi
    .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
    .mockReturnValue('data:image/png;base64,iVBORw==');
  return { image, drawImage, read };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each(['light', 'dark'] as const)('embeds the %s logo at its natural aspect', async (tone) => {
  const { image, drawImage, read } = drawingSurface();
  const result = loadBrandLogoPng(tone);
  expect(image.src).toBe(location.origin + BRAND_LOGO.png[tone]);
  expect(image.crossOrigin).toBe('anonymous');
  image.onload();
  expect(drawImage).toHaveBeenCalledWith(image, 0, 0);
  expect(read).toHaveBeenCalledWith('image/png');
  expect(read.mock.contexts[0]).toMatchObject({ width: 980, height: 120 });
  expect(await result).toEqual({
    bytes: new Uint8Array([137, 80, 78, 71]),
    aspect: BRAND_LOGO.aspect,
  });
});

it('allows the document to finish with no image after four seconds', async () => {
  vi.useFakeTimers();
  const { image } = drawingSurface();
  const ready = vi.fn();
  const result = loadBrandLogoPng('dark').then(ready);
  await vi.advanceTimersByTimeAsync(3999);
  expect(ready).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await result;
  expect(ready).toHaveBeenCalledWith(null);
  image.onload();
  expect(ready).toHaveBeenCalledOnce();
});

it('returns no image if the logo cannot be loaded or has no area', async () => {
  const { image, drawImage } = drawingSurface();
  const failed = loadBrandLogoDataUrl('dark');
  image.onerror();
  expect(await failed).toBeNull();
  image.naturalHeight = 0;
  const empty = loadBrandLogoDataUrl('light');
  image.onload();
  expect(await empty).toBeNull();
  expect(drawImage).not.toHaveBeenCalled();
});

it('leaves unreadable or corrupt images out of the document', async () => {
  const { image, read } = drawingSurface();
  read
    .mockImplementationOnce(() => {
      throw new Error('Canvas cannot be read');
    })
    .mockReturnValueOnce('data:,')
    .mockReturnValueOnce('data:image/png;base64,???');
  for (let i = 0; i < 3; i++) {
    const result = loadBrandLogoPng('dark');
    image.onload();
    expect(await result).toBeNull();
  }
});
