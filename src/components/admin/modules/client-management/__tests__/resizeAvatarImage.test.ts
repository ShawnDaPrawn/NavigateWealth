// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AVATAR_OUTPUT_SIZE, resizeAvatarImage } from '../resizeAvatarImage';

const photo = new File(['photo'], 'phone.png', { type: 'image/png' });
const small = new Blob(['small'], { type: 'image/jpeg' });
const drawImage = vi.fn();
const close = vi.fn();
const toBlob = vi.fn();
const size = AVATAR_OUTPUT_SIZE;

beforeEach(() => {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 4000, height: 3000, close })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(toBlob);
  toBlob.mockImplementation((done: BlobCallback) => done(small));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('resizeAvatarImage', () => {
  it('cuts the middle square out of a photo, the right way up, as a small JPEG', async () => {
    expect(await resizeAvatarImage(photo)).toBe(small);
    expect(createImageBitmap).toHaveBeenCalledWith(photo, { imageOrientation: 'from-image' });
    const [bitmap, ...where] = drawImage.mock.calls[0];
    expect(bitmap).toMatchObject({ width: 4000 });
    expect(where).toEqual([500, 0, 3000, 3000, 0, 0, size, size]);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', expect.any(Number));
    expect(close).toHaveBeenCalledOnce();
  });

  it('says so when the browser cannot process the photo, and lets go of it', async () => {
    toBlob.mockImplementation((done: BlobCallback) => done(null));
    await expect(resizeAvatarImage(photo)).rejects.toThrow('Could not process image');
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    await expect(resizeAvatarImage(photo)).rejects.toThrow('not supported');
    expect(close).toHaveBeenCalledTimes(2);
  });
});
