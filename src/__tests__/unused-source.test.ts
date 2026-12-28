// @vitest-environment node
/**
 * Every source file must be used by something that runs.
 *
 * WHY THIS EXISTS. In December 2026, 125 files under `src` (about 15,000 lines)
 * were imported by nothing that runs: screens that had been replaced, helpers
 * whose caller had gone, and a few features that no page had ever opened. Their
 * own tests passed, so they looked like working features and were kept up to
 * date with the rest. Most of them were deleted. Nothing else fails when a page
 * loses its route, so this test does.
 *
 * It starts from everything that runs by itself: `src/main.tsx`, which
 * index.html loads, and every file outside `src` (the Edge Functions, the
 * middleware, the scripts, the configs). It follows the imports from there. An
 * import that only a test makes, or that stands in a comment, is not a use.
 *
 * WHEN THIS FAILS, it names the file. Connect it (a page needs a route, a part
 * needs a screen that shows it), or delete it together with its tests.
 *
 * `NOT_CONNECTED` holds the files that were kept, each with its reason. The list
 * only gets shorter: when one of them is connected or deleted, take its line out
 * in the same change.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import ts from 'typescript';

const repoRoot = resolve(__dirname, '../..');

const KIT = 'Part of the component kit, which may hold parts no screen uses yet.';
const TO_DO = 'To-Do is being rebuilt, and that work decides about it.';

const NOT_CONNECTED: Record<string, string> = {
  'src/components/ui/aspect-ratio.tsx': KIT,
  'src/components/ui/breadcrumb.tsx': KIT,
  'src/components/ui/carousel.tsx': KIT,
  'src/components/ui/chart.tsx': KIT,
  'src/components/ui/context-menu.tsx': KIT,
  'src/components/ui/drawer.tsx': KIT,
  'src/components/ui/hover-card.tsx': KIT,
  'src/components/ui/menubar.tsx': KIT,
  'src/components/ui/pagination.tsx': KIT,
  'src/components/ui/sidebar.tsx': KIT,

  'src/components/admin/modules/tasks/components/TaskSetup.tsx': TO_DO,
  'src/components/admin/modules/tasks/components/index.ts': TO_DO,

  'src/components/admin/modules/communication/components/CommunicationValidation.tsx':
    'Shows who may receive a message before it is sent: built, but not part of the composer.',
  'src/components/admin/modules/communication/components/WhatsAppComposer.tsx':
    'Writes a WhatsApp message: the composer still shows that channel as "Soon".',
  'src/components/admin/modules/esign/components/EnvelopeThumbnail.tsx':
    'The picture of page 1 left the envelope list in #506: the owner decides if it comes back.',
  'src/components/admin/modules/publications/components/ReviewQueue.tsx':
    'Lists the drafts the automation wrote: built, but no screen shows it.',
  'src/components/pages/portfolio/components/DocumentUploadModal.tsx':
    'Lets a client upload a document: built, but no page opens it.',
  'src/components/pages/portfolio/components/EventsCard.tsx':
    'Shows a client the coming reviews and meetings: built, but no page shows it.',
  'src/components/pages/portfolio/utils.ts': 'Formats the dates on EventsCard, and nothing else.',
  'src/components/pages/profile/validationHelpers.ts':
    'Checks ID, passport and phone numbers: built, but the client profile does not call it.',
};

const isTest = (file: string) => /__tests__\/|\.(test|spec)\.|^(src\/test|e2e)\//.test(file);

/** Tracked code and new files not added yet. The design system is a package of its own. */
const files = new Set(
  execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: repoRoot,
    maxBuffer: 64 * 1024 * 1024,
  })
    .toString('utf8')
    .split('\0')
    .filter((file) => /\.(tsx?|mjs|cjs|js)$/.test(file) && !isTest(file))
    .filter((file) => !file.startsWith('design-system/') && existsSync(join(repoRoot, file))),
);

const sources = [...files].filter((file) => file.startsWith('src/') && !file.endsWith('.d.ts'));
const entries = ['src/main.tsx', ...[...files].filter((file) => !file.startsWith('src/'))];

/** The file an import names, or undefined when it names a package or a picture. */
function importedFile(from: string, name: string): string | undefined {
  if (!name.startsWith('@/') && !name.startsWith('.')) return undefined;
  const path = name.startsWith('@/')
    ? posix.join('src', name.slice(2))
    : posix.join(posix.dirname(from), name);
  const inFolder = [posix.join(path, 'index.ts'), posix.join(path, 'index.tsx')];
  return [path, `${path}.ts`, `${path}.tsx`, ...inFolder].find((file) => files.has(file));
}

// Walking a Set also visits what is added on the way, so this ends when no
// import leads to a file it has not read.
const reached = new Set(entries);
for (const file of reached) {
  const code = readFileSync(join(repoRoot, file), 'utf8');
  for (const { fileName } of ts.preProcessFile(code, true, true).importedFiles) {
    const next = importedFile(file, fileName);
    if (next) reached.add(next);
  }
}

const unused = sources.filter((file) => !reached.has(file));

describe('unused source files', () => {
  it('reads the source and its entry points (so a broken scan cannot pass)', () => {
    expect(sources.length).toBeGreaterThan(2500);
    expect(entries.length).toBeGreaterThan(50);
    expect(reached.size).toBeGreaterThan(2500);
  });

  it('has no source file that nothing running imports', () => {
    expect(
      unused.filter((file) => !(file in NOT_CONNECTED)),
      'Connect each of these, or delete it with its tests. See the note at the top of this file.',
    ).toEqual([]);
  });

  it('lists no file that is connected by now, or gone', () => {
    const settled = Object.keys(NOT_CONNECTED)
      .filter((file) => !unused.includes(file))
      .map((file) => `${file} ${files.has(file) ? 'is connected' : 'is gone'}`);

    expect(settled, 'Take these lines out of NOT_CONNECTED.').toEqual([]);
  });
});
