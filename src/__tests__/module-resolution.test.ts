// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// Vite tries extensions in order. On a case-insensitive checkout, an import of
// ./Panel can resolve to panel.ts before the intended Panel.tsx is considered.
// Inspect Git's spellings so the check catches the same pairs on Linux and macOS.
function ambiguousModules(paths: string[]): string[][] {
  const byStem = new Map<string, string[]>();
  for (const path of paths) {
    if (/\.d\.[cm]?ts$/i.test(path)) continue;
    const stem = path.replace(/\.(?:[mc]?[jt]s|[jt]sx)$/i, '');
    if (stem === path) continue;

    const key = stem.normalize('NFC').toLowerCase();
    const files = byStem.get(key) ?? [];
    files.push(path);
    byStem.set(key, files);
  }
  return [...byStem.values()].filter((files) => files.length > 1);
}

describe('extensionless module resolution', () => {
  it('finds the calculator collision even on a case-sensitive filesystem', () => {
    const pair = ['src/sections/NextStep.tsx', 'src/sections/nextStep.ts'];
    expect(ambiguousModules(pair)).toEqual([pair]);
  });

  it('allows separate folders, declarations, styles and unambiguous component names', () => {
    expect(
      ambiguousModules([
        'src/sections/NextStepPanel.tsx',
        'src/sections/nextStep.ts',
        'src/sections/nextStep.d.ts',
        'src/sections/nextStep.css',
        'src/pages/NextStep.tsx',
      ]),
    ).toEqual([]);
  });

  it('keeps every source module unambiguous across build platforms', () => {
    const files = execFileSync('git', ['ls-files', '-z', '--', 'src'], { encoding: 'utf8' });
    expect(ambiguousModules(files.split('\0'))).toEqual([]);
  });
});
