/**
 * Every public calculator has its own photograph.
 *
 * The sources live in `src/assets/calculator-cards/<id>.jpg` and are served
 * as `calc-<id>` (`scripts/brand/optimize-images.mjs`). A calculator is put on
 * the website by adding it to public-calculators.json; this fails until it
 * also has a photograph and its variants are built. The series already holds
 * the starter set's next calculators (ROADMAP §9c item 16.4), so each is
 * ready when it is published; a source for a calculator the admin does not
 * have fails.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findCalculator } from '../../shared/calculators/catalogue';
import { PUBLIC_CALCULATORS } from '../../shared/calculators/publicCatalogue';
import { getOptimizedWidths } from '../../utils/optimizedImages';
import { jpegSize } from '../../components/pages/__tests__/jpegSize';
import { calculatorPhoto } from '../sections/calculatorPhotos';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SOURCE_DIR = join(REPO_ROOT, 'src', 'assets', 'calculator-cards');
const OPTIMIZED_DIR = join(REPO_ROOT, 'public', 'img', 'optimized');

describe('calculator photographs', () => {
  it.each(PUBLIC_CALCULATORS.map((calculator) => [calculator.id] as const))(
    '%s has its own 4:3 source of at least 1440 px, under 1 MB, and every variant',
    (id) => {
      const source = join(SOURCE_DIR, `${id}.jpg`);
      expect(existsSync(source), `${source} is missing`).toBe(true);
      const { width, height } = jpegSize(source);
      expect(width).toBeGreaterThanOrEqual(1440);
      expect(width * 3).toBe(height * 4);
      expect(statSync(source).size).toBeLessThan(1024 * 1024);

      const { imageKey, src } = calculatorPhoto(id);
      expect(imageKey).toBe(`calc-${id}`);
      expect(src.endsWith('.webp')).toBe(true);
      for (const w of getOptimizedWidths()) {
        for (const ext of ['avif', 'webp']) {
          const file = join(OPTIMIZED_DIR, `${imageKey}-${w}.${ext}`);
          expect(existsSync(file), `${file} is missing: run npm run optimize:images`).toBe(true);
        }
      }
    },
  );

  it('keeps a source only for a calculator the admin has, ready for when it is published', () => {
    const sources = readdirSync(SOURCE_DIR)
      .filter((name) => name.endsWith('.jpg'))
      .map((name) => name.slice(0, -'.jpg'.length));
    expect(sources.filter((id) => !findCalculator(id))).toEqual([]);
  });

  it('gives each calculator a different photograph', () => {
    const keys = PUBLIC_CALCULATORS.map((calculator) => calculatorPhoto(calculator.id).imageKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
