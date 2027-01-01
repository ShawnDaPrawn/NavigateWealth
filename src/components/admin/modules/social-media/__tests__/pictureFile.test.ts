import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPicture, pictureFilename } from '../pictureFile';

afterEach(() => vi.unstubAllGlobals());

describe('a generated picture as a file', () => {
  it('takes its extension from where it is stored', () => {
    expect(pictureFilename('x-ai', 'user/a.jpg')).toBe('navigate-wealth-x-ai.jpg');
    expect(pictureFilename('x-ai', 'user/a.PNG')).toBe('navigate-wealth-x-ai.png');
    expect(pictureFilename('x-ai', 'user/a')).toBe('navigate-wealth-x-ai.jpg');
  });

  it('does not take an expired link for a picture', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('expired', { status: 400 })));
    await expect(fetchPicture('/old')).rejects.toThrow(/could not be read/);
  });
});
