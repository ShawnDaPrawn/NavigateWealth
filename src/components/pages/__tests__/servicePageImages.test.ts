/**
 * The eight service pages show one photograph series.
 * ===================================================
 *
 * Every hero and product tab on the service pages is a photograph from one
 * generated series, drawn to a single art direction so the pages read as one
 * set. The source files live in `src/assets/service-pages/<name>.jpg`;
 * `npm run optimize:images` serves each as `service-<name>` under
 * `public/img/optimized/`, and the pages name those keys.
 *
 * Before this series the pages mixed Figma stock exports with hot-linked
 * Unsplash URLs, and one product (Estate planning, Trust Structures) showed a
 * different picture in each design: its `image` imported one file while its
 * `imageKey` named another. So this checks, as source text:
 *   - no service page imports a Figma export or links to Unsplash;
 *   - each `image` / `heroImage` binding resolves to the same key as the
 *     `imageKey` / `heroImageKey` beside it;
 *   - every key has its source photo, every source photo is used, once;
 *   - each source is square and at least the widest variant (1440 px).
 *
 * That the variants themselves exist is optimized-image-coverage.test.ts's job.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOptimizedWidths } from '../../../utils/optimizedImages';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const PAGES_DIR = join(REPO_ROOT, 'src', 'components', 'pages');
const SOURCE_DIR = join(REPO_ROOT, 'src', 'assets', 'service-pages');

const SERVICE_PAGES = [
  'FinancialPlanningPage.tsx',
  'RiskManagementPage.tsx',
  'MedicalAidPage.tsx',
  'RetirementPlanningPage.tsx',
  'InvestmentManagementPage.tsx',
  'EmployeeBenefitsPage.tsx',
  'TaxPlanningPage.tsx',
  'EstatePlanningPage.tsx',
];

/** Width and height from a baseline or progressive JPEG's SOF marker. */
function jpegSize(file: string): { width: number; height: number } {
  const buf = readFileSync(file);
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) throw new Error(`${file}: not a JPEG marker at ${i}`);
    const marker = buf[i + 1];
    const length = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  throw new Error(`${file}: no SOF marker`);
}

interface PageImages {
  file: string;
  /** binding name -> key it is built from */
  bindings: Map<string, string>;
  /** [binding, key named beside it] for every image / imageKey pair */
  pairs: Array<[string, string]>;
}

function readPage(file: string): PageImages {
  const source = readFileSync(join(PAGES_DIR, file), 'utf8');
  const bindings = new Map(
    [...source.matchAll(/const (\w+) = getOptimizedFallbackUrl\('([a-z0-9-]+)'\);/g)].map(
      (m) => [m[1], m[2]] as const,
    ),
  );
  const pairs: Array<[string, string]> = [
    ...[...source.matchAll(/\bimage: (\w+),\s*\n\s*imageKey: '([a-z0-9-]+)',/g)].map(
      (m) => [m[1], m[2]] as [string, string],
    ),
    ...[...source.matchAll(/\bheroImage: (\w+),\s*\n\s*heroImageKey: '([a-z0-9-]+)',/g)].map(
      (m) => [m[1], m[2]] as [string, string],
    ),
  ];
  return { file, bindings, pairs };
}

const pages = SERVICE_PAGES.map(readPage);
const sources = readdirSync(SOURCE_DIR).filter((name) => name.endsWith('.jpg'));

describe('service page photographs', () => {
  it.each(SERVICE_PAGES)('%s uses no Figma export or Unsplash link', (file) => {
    const source = readFileSync(join(PAGES_DIR, file), 'utf8');
    expect(source).not.toMatch(/figma:asset\//);
    expect(source).not.toMatch(/images\.unsplash\.com/);
  });

  it.each(pages.map((p) => [p.file, p] as const))(
    '%s: every image is shown under the key it is built from',
    (_file, page) => {
      // A hero and at least one product in each group.
      expect(page.pairs.length).toBeGreaterThanOrEqual(3);
      expect(page.pairs.some(([, key]) => key.endsWith('-hero'))).toBe(true);
      const wrong = page.pairs
        .filter(([binding, key]) => page.bindings.get(binding) !== key)
        .map(
          ([binding, key]) =>
            `${binding}: built from ${page.bindings.get(binding)}, shown as ${key}`,
        );
      expect(wrong).toEqual([]);
    },
  );

  it('every key has its source photo, and every photo is used exactly once', () => {
    const used = pages.flatMap((p) => p.pairs.map(([, key]) => key));
    const keysFromSources = sources.map((name) => `service-${name.slice(0, -'.jpg'.length)}`);

    const missing = used.filter((key) => !keysFromSources.includes(key));
    const unused = keysFromSources.filter((key) => !used.includes(key));
    const repeated = used.filter((key, i) => used.indexOf(key) !== i);

    expect(missing, 'keys with no src/assets/service-pages photo').toEqual([]);
    expect(unused, 'photos no page shows').toEqual([]);
    expect(repeated, 'photos shown twice').toEqual([]);
  });

  it.each(sources)('%s is square, full size and a sensible weight', (name) => {
    const file = join(SOURCE_DIR, name);
    const { width, height } = jpegSize(file);
    const widest = Math.max(...getOptimizedWidths());
    expect(width).toBe(height);
    expect(width).toBeGreaterThanOrEqual(widest);
    expect(statSync(file).size).toBeLessThan(1_000_000);
  });
});
