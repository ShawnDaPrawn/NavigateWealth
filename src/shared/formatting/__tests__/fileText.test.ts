// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fileText, textOf } from '../fileText';

const utf8 = (text: string) => new TextEncoder().encode(text);
const utf16 = (text: string) =>
  Uint8Array.from(
    [...`\uFEFF${text}`].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8]),
  );
/** "André – R5 €" as Excel and Notepad save it on Windows. */
const WINDOWS = Uint8Array.from([
  0x41, 0x6e, 0x64, 0x72, 0xe9, 0x20, 0x96, 0x20, 0x52, 0x35, 0x20, 0x80,
]);

describe('the text of a file', () => {
  it.each([
    ['UTF-8', utf8('André – Ṋkosi'), 'André – Ṋkosi'],
    ['UTF-8 with the mark Excel wants', utf8('\uFEFFAndré – Ṋkosi'), 'André – Ṋkosi'],
    ['UTF-16, "Unicode text" in Excel', utf16('André – Ṋkosi'), 'André – Ṋkosi'],
    ['the Windows alphabet', WINDOWS, 'André – R5 €'],
    ['plain letters only', utf8('Andre'), 'Andre'],
    ['nothing', new Uint8Array(), ''],
  ])('is read whole from %s', (_name, bytes, text) => {
    expect(textOf(bytes)).toBe(text);
  });

  it('loses only the damaged letter of a UTF-8 file, not every accent in it', () => {
    const bytes = Uint8Array.from([...utf8('José, Zoë, Ren'), 0xe9, ...utf8(' and André')]);
    expect(textOf(bytes)).toBe('José, Zoë, Ren\uFFFD and André');
  });

  it('is read from a chosen file too', async () => {
    expect(await fileText(new File([WINDOWS], 'signers.csv'))).toBe('André – R5 €');
  });
});

/**
 * WHY THIS EXISTS: five screens read a chosen file with `file.text()`, which takes every
 * file for UTF-8. A list saved by Excel on Windows went on with "Andr\uFFFD" as a signer's
 * name and a password that no longer opened anything, and nobody was told.
 * WHEN THIS FAILS: read the file with `fileText`. The two files named here read JSON,
 * which is always UTF-8.
 */
it('is how every text file that a person chooses is read', () => {
  const reading = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src'], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 64,
  })
    .split('\n')
    .filter((path) => /\.tsx?$/.test(path) && !path.includes('__tests__') && existsSync(path))
    .filter((path) => /\bfile\.text\(\)|\.readAsText\(/.test(readFileSync(path, 'utf8')));
  expect(reading).toEqual([
    'src/components/admin/modules/publications/PublicationsSettings.tsx',
    'src/components/admin/modules/resources/utils.tsx',
  ]);
});
