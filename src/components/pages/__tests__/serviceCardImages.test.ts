/**
 * The service cards show one photograph series.
 * =============================================
 *
 * The eight service cards on the home page and the eight rows on /services
 * share one generated photograph per service, drawn to the same art direction
 * as the service pages (src/assets/service-pages). The sources live in
 * `src/assets/service-cards/<name>.jpg`; `npm run optimize:images` serves each
 * as `card-<name>`, and the two data files name those keys.
 *
 * Before this series both lists imported Figma stock exports, and Retirement
 * Planning borrowed a consultation photo under a "WORKAROUND" alias. So this
 * checks, as source text:
 *   - neither list imports a Figma export;
 *   - each `image` binding resolves to the same key as the `imageKey` beside it;
 *   - each service shows its own photograph, in both lists;
 *   - every source photo is used and every key has a source;
 *   - each source is 4:3 and at least the widest variant (1440 px).
 *
 * That the variants themselves exist is optimized-image-coverage.test.ts's job.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOptimizedWidths } from '../../../utils/optimizedImages';
import { jpegSize } from './jpegSize';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const PAGES_DIR = join(REPO_ROOT, 'src', 'components', 'pages');
const SOURCE_DIR = join(REPO_ROOT, 'src', 'assets', 'service-cards');

/** Each service's page, and the card photograph that belongs to it. */
const CARD_FOR_PATH: Record<string, string> = {
  '/risk-management': 'card-risk',
  '/medical-aid': 'card-medical',
  '/retirement-planning': 'card-retirement',
  '/investment-management': 'card-investment',
  '/employee-benefits': 'card-employee-benefits',
  '/tax-planning': 'card-tax',
  '/estate-planning': 'card-estate',
  '/financial-planning': 'card-financial',
};

/** The data file, and the property each entry names its page with. */
const LISTS = [
  { file: 'homePageData.tsx', pathProp: 'link' },
  { file: 'servicesPageData.ts', pathProp: 'path' },
] as const;

interface Card {
  binding: string;
  key: string;
  path: string;
}

function readList(file: string, pathProp: string) {
  const source = readFileSync(join(PAGES_DIR, file), 'utf8');
  const bindings = new Map(
    [...source.matchAll(/const (\w+) = getOptimizedFallbackUrl\('([a-z0-9-]+)'\);/g)].map(
      (m) => [m[1], m[2]] as const,
    ),
  );
  const pattern = new RegExp(
    String.raw`\bimage: (\w+),\s*\n\s*imageKey: '([a-z0-9-]+)',[\s\S]*?\b${pathProp}: '([^']+)'`,
    'g',
  );
  const cards: Card[] = [...source.matchAll(pattern)].map((m) => ({
    binding: m[1],
    key: m[2],
    path: m[3],
  }));
  return { source, bindings, cards };
}

const sources = readdirSync(SOURCE_DIR).filter((name) => name.endsWith('.jpg'));
const keysFromSources = sources.map((name) => `card-${name.slice(0, -'.jpg'.length)}`);

describe('service card photographs', () => {
  describe.each(LISTS)('$file', ({ file, pathProp }) => {
    const list = readList(file, pathProp);

    it('imports no Figma export', () => {
      expect(list.source).not.toMatch(/figma:asset\//);
    });

    it('has a card for every service', () => {
      expect(list.cards.map((c) => c.path).sort()).toEqual(Object.keys(CARD_FOR_PATH).sort());
    });

    it('shows every image under the key it is built from', () => {
      const wrong = list.cards
        .filter((c) => list.bindings.get(c.binding) !== c.key)
        .map((c) => `${c.binding}: built from ${list.bindings.get(c.binding)}, shown as ${c.key}`);
      expect(wrong).toEqual([]);
    });

    it("shows each service's own photograph", () => {
      const wrong = list.cards
        .filter((c) => CARD_FOR_PATH[c.path] !== c.key)
        .map((c) => `${c.path} shows ${c.key}, expected ${CARD_FOR_PATH[c.path]}`);
      expect(wrong).toEqual([]);
    });
  });

  it('every card photograph has a source, and every source is used', () => {
    const used = Object.values(CARD_FOR_PATH);
    expect(used.filter((key) => !keysFromSources.includes(key))).toEqual([]);
    expect(keysFromSources.filter((key) => !used.includes(key))).toEqual([]);
  });

  it.each(sources)('%s is 4:3, full size and a sensible weight', (name) => {
    const file = join(SOURCE_DIR, name);
    const { width, height } = jpegSize(file);
    const widest = Math.max(...getOptimizedWidths());
    expect(width * 3).toBe(height * 4);
    expect(width).toBeGreaterThanOrEqual(widest);
    expect(statSync(file).size).toBeLessThan(1_000_000);
  });
});
