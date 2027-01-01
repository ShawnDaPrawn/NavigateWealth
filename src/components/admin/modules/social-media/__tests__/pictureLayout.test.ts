import { describe, expect, it } from 'vitest';
import { hasWords, layoutPicture, NO_WORDS, type PictureWords } from '../picture/pictureLayout';
import { SOCIAL_IMAGE_FORMATS, socialImageFormat } from '@/shared/social/imageFormats';

/** Every letter half as wide as the type is high. */
const measure = (text: string, { font }: { font: string }) =>
  text.length * 0.5 * Number(/(\d+)px/.exec(font)?.[1]);
const words: PictureWords = {
  headline: 'Your first home starts long before the keys',
  support: 'A deposit plan worked out around your real budget.',
  logo: true,
  at: 'bottom',
};

describe('the words on a picture', () => {
  it.each(Object.keys(SOCIAL_IMAGE_FORMATS) as Array<keyof typeof SOCIAL_IMAGE_FORMATS>)(
    'stay inside a %s picture, at the top and at the bottom, however long',
    (format) => {
      const size = socialImageFormat(format);
      for (const at of ['top', 'bottom'] as const) {
        for (const headline of [words.headline, `${words.headline} `.repeat(2).trim()]) {
          const laid = layoutPicture(size, { ...words, headline, at }, measure, 5);
          expect(laid.headline!.lines.join(' ')).toBe(headline);
          for (const block of [laid.headline!, laid.support!]) {
            expect(block.y).toBeGreaterThanOrEqual(0);
            for (const line of block.lines) {
              expect(laid.x + measure(line, block)).toBeLessThanOrEqual(size.width - laid.x);
            }
          }
          expect(laid.support!.y).toBeGreaterThan(laid.headline!.y);
          expect(laid.logo!.y + laid.logo!.height).toBeLessThanOrEqual(size.height);
        }
      }
    },
  );

  it('do not leave one word by itself on the last line', () => {
    const size = socialImageFormat('instagram');
    const { lines } = layoutPicture(size, words, measure, 5).headline!;
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.at(-1)!.split(' ').length).toBeGreaterThan(1);
  });

  it('keep clear of the controls an app draws over a story', () => {
    const size = socialImageFormat('instagram_story');
    const top = layoutPicture(size, { ...words, at: 'top' }, measure, 5);
    const bottom = layoutPicture(size, words, measure, 5);
    expect(top.headline!.y).toBeGreaterThan(size.height * 0.12);
    expect(bottom.logo!.y + bottom.logo!.height).toBeLessThan(size.height * 0.88);
  });

  it('are none when only spaces were typed', () => {
    expect(hasWords({ ...NO_WORDS, headline: '  ' })).toBe(false);
    expect(hasWords({ ...NO_WORDS, logo: true })).toBe(true);
  });
});
