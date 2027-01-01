import { expect, it, vi } from 'vitest';
import { drawPicture } from '../picture/drawPicture';
import { NO_WORDS } from '../picture/pictureLayout';

it('fills the frame without stretching a picture of another shape', () => {
  const drawImage = vi.fn();
  const context = {
    drawImage,
    measureText: (text: string) => ({ width: text.length * 10 }),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    fillRect: vi.fn(),
    fillText: vi.fn(),
  };
  const canvas = { getContext: () => context } as unknown as HTMLCanvasElement;
  const picture = { width: 1536, height: 1024 } as ImageBitmap;
  drawPicture(canvas, picture, { width: 1536, height: 800 }, { ...NO_WORDS, headline: 'A' }, null);
  const [, left, top, width, height] = drawImage.mock.calls[0];
  expect(width / height).toBeCloseTo(1536 / 1024);
  expect([left, top]).toEqual([0, -112]);
  expect(height + top).toBeGreaterThanOrEqual(800);
});
