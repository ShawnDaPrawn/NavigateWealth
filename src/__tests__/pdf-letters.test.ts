/**
 * Every PDF the app and the server write takes any text.
 *
 * One character that a PDF's built-in fonts lack made pdf-lib refuse the whole
 * document and jsPDF garble the whole line. `src/shared/formatting/pdfLetters.ts`
 * has the two ways out; a writer that uses the built-in fonts without one of
 * them works until somebody types a "≥".
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../..');

const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'supabase/functions'],
  { cwd: repoRoot, encoding: 'utf8' },
)
  .split('\n')
  .filter((file) => /\.tsx?$/.test(file) && !/\/__tests__\/|\.test\.tsx?$/.test(file));

/** What a file does to a document, as far as its letters are concerned. */
function lettersOf(source: string): 'any' | 'only some' | 'none' {
  const jsPdf = /new jspdf\(/i.test(source);
  const pdfLib = /embedFont\(\s*StandardFonts\./.test(source);
  // A document made of pictures alone draws no letters.
  if (!pdfLib && !(jsPdf && /\.text\(|import .*pdf-(cover|snapshot|details)/.test(source)))
    return 'none';
  return /\b(drawsAnyText|takesAnyText|oneLine)\(/.test(source) ? 'any' : 'only some';
}

/** Writers whose built-in fonts only carry words the program wrote itself. */
const OWN_WORDS_ONLY = ['src/supabase/functions/wills/will-pdf-fonts.ts'];

const letters = new Map(
  files.map((file) => [file, lettersOf(readFileSync(join(repoRoot, file), 'utf8'))]),
);
const which = (kind: string) => [...letters].filter(([, is]) => is === kind).map(([file]) => file);

describe('the documents', () => {
  it('takes any text in every PDF it writes', () => {
    expect(which('only some').filter((file) => !OWN_WORDS_ONLY.includes(file))).toEqual([]);
  });

  it('sees the writers, so that the rule above says something', () => {
    expect(which('any').length).toBeGreaterThanOrEqual(12);
    expect(which('only some')).toEqual(OWN_WORDS_ONLY);
  });

  it('tells a writer that would fail from one that does not', () => {
    expect(lettersOf("const d = new jsPDF({}); d.text('x', 1, 1);")).toBe('only some');
    expect(lettersOf("const d = drawsAnyText(new JsPdf({})); d.text('x', 1, 1);")).toBe('any');
    expect(lettersOf('await pdf.embedFont(StandardFonts.Helvetica)')).toBe('only some');
    expect(lettersOf('takesAnyText(await pdf.embedFont(StandardFonts.Helvetica))')).toBe('any');
    expect(lettersOf("const d = new jsPDF({}); d.addImage(picture, 'PNG', 1, 1);")).toBe('none');
  });
});
