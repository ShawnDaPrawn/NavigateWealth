// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseCsv, spreadsheetSource, toCsv } from '../csv';

it('quotes every text, so a comma, a quote or a new line stays in its cell', () => {
  expect(
    toCsv([
      ['Name', 'Note'],
      ['Botha, "PJ"', 'line 1\nline 2'],
    ]),
  ).toBe('"Name","Note"\n"Botha, ""PJ""","line 1\nline 2"');
});

it('defuses a text that a spreadsheet would run, and leaves a negative amount a number', () => {
  const typed = ['=1+1', '+27', '-x', '@SUM(A1)', '\t=1', 'a=b'];
  expect(toCsv([typed])).toBe(`"'=1+1","'+27","'-x","'@SUM(A1)","'\t=1","a=b"`);
  expect(toCsv([[-250, 0, null, undefined, '']])).toBe('-250,0,"","",""');
});

it('reads its own files back, and the ones Excel saves with South African settings', () => {
  const rows = [
    ['Name', 'Note'],
    ['Botha, "PJ"', 'line 1\nline 2'],
  ];
  expect(parseCsv(toCsv(rows))).toEqual(rows);
  expect(parseCsv('Name;Amount\r\nNkosi;"1 250,50"\r\n;;\r\n')).toEqual([
    ['Name', 'Amount'],
    ['Nkosi', '1 250,50'],
  ]);
});

it('reads a CSV without the mark as UTF-8, and leaves a workbook and Windows text to the library', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  expect(spreadsheetSource(bytes('André'))).toEqual({ data: 'André', type: 'string' });
  expect(spreadsheetSource(bytes('\uFEFFAndré'))).toEqual({ data: 'André', type: 'string' });
  expect(spreadsheetSource(bytes('PK zipped')).type).toBe('array');
  const windows = Uint8Array.from([0x41, 0x6e, 0x64, 0x72, 0xe9]);
  expect(spreadsheetSource(windows)).toEqual({ data: windows, type: 'array' });
});

/**
 * WHY THIS EXISTS: the client list wrote whatever name a person signed up with into the
 * file as it was. Three exports beside it had each worked out a safe cell for themselves.
 * And three of the four imports read "André" from a Google Sheets file as "AndrÃ©".
 * WHEN THIS FAILS: write the rows with `toCsv` and hand the text to `saveCsv`; hand
 * `XLSX.read` what `spreadsheetSource` returns.
 */
it('is how every CSV file of the app is written, and every spreadsheet read', () => {
  const sources = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src'], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 64,
  })
    .split('\n')
    .filter((file) => /\.tsx?$/.test(file) && !file.includes('__tests__') && existsSync(file))
    .map((file) => [file, readFileSync(file, 'utf8')]);
  const using = (what: RegExp) => sources.filter(([, source]) => what.test(source));
  expect(using(/new Blob\([^;]*text\/csv/).map(([file]) => file)).toEqual([
    'src/utils/platform/saveFile.ts',
  ]);
  const readers = using(/XLSX\.read\(/);
  expect(readers.length).toBeGreaterThan(3);
  expect(readers.filter(([, source]) => !source.includes('= spreadsheetSource('))).toEqual([]);
});
