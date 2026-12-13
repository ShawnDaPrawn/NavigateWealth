/**
 * Tap targets in the will builder are sized in pixels.
 *
 * This app's root font size is 14px (`--font-size` in styles/globals.css), so
 * Tailwind's `h-11` is 38.5px, not 44px, and `text-base` is 14px, small
 * enough that an iPhone zooms the page when the field is tapped. A browser
 * check at 390px found every button of the builder at 39px. GUIDELINES §8.7
 * asks for 44px, so heights meant for a finger are written `h-[44px]`.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/tapTargets.test.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const HERE = join(__dirname, '..');

function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const FILES = [...sources(HERE), join(HERE, '..', 'PortalSheetDialog.tsx')];

describe('tap targets in the will builder', () => {
  it('has files to read', () => {
    expect(FILES.length).toBeGreaterThan(2);
  });

  it.each(FILES.map((file) => [file.slice(HERE.length - 'will-builder'.length), file]))(
    '%s sizes nothing for a finger in rem',
    (_name, file) => {
      const text = readFileSync(file, 'utf8');
      // 44px and 48px written as h-11, h-12, min-h-11, size-11 and so on.
      expect(text.match(/(?<![\w:-])(?:min-)?(?:h|size)-1[12](?![\w-])/g) ?? []).toEqual([]);
      // A field's text on a phone is 16px, written in pixels.
      expect(text.match(/text-base[^'"`]*sm:text-sm/g) ?? []).toEqual([]);
      // The kit's dropdown sets its own height by attribute, which a plain
      // height class does not override: it was 32px tall on a phone.
      if (text.includes('<SelectTrigger')) {
        expect(text).toContain('data-[size=default]:h-[44px]');
      }
    },
  );
});
