// @vitest-environment node
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { afterEach, expect, it, vi } from 'vitest';
import { createBrandedReportWorkbook } from '../utils';

// ExcelJS's streaming reader uses the scoped unzipper override in package.json.
// Exercise the actual archive, including shared strings and currency values.
it('round trips exported client values through both ExcelJS readers', async () => {
  const source = await createBrandedReportWorkbook(
    [{ Client: 'Example', Premium: 1250.5 }],
    'Premiums',
    { reportName: 'Premiums' },
  );
  const bytes = await source.xlsx.writeBuffer();
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(bytes);
  expect(loaded.getWorksheet('Premiums')?.getCell('B6').value).toBe(1250.5);
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([bytes]), {
    sharedStrings: 'cache',
  });
  const records = [];
  for await (const sheet of reader) {
    for await (const row of sheet) {
      if (row.number >= 6) records.push([row.getCell(1).value, row.getCell(2).value]);
    }
  }
  expect(records).toEqual([
    ['Example', 1250.5],
    [expect.stringContaining('Navigate Wealth confidential report'), null],
  ]);
}, 60000);

afterEach(() => vi.unstubAllEnvs());

// ExcelJS writes a date's UTC day. The firm's browsers run two hours ahead.
it('shows the same day in the sheet as on record, on a South African clock', async () => {
  vi.stubEnv('TZ', 'Africa/Johannesburg');
  expect(new Date('2026-02-28T00:00:00').getTimezoneOffset()).toBe(-120);

  const written = {
    'Submitted Date': '2026/02/28', // how the server prints a day
    'Date of Birth': '1980-05-17',
    'Last Updated': '2026-02-28T22:30:00.000Z', // 00:30 on 1 March
    'Completed By': 'Adviser 1',
    'Created Date': '',
  };
  const source = await createBrandedReportWorkbook([written], 'Dates', { reportName: 'Dates' });
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(await source.xlsx.writeBuffer());
  const cells = ['A6', 'B6', 'C6', 'D6'].map((cell) => loaded.getWorksheet('Dates')?.getCell(cell));

  expect(cells.slice(0, 3).map((cell) => (cell?.value as Date).toISOString().slice(0, 10))).toEqual(
    ['2026-02-28', '1980-05-17', '2026-03-01'],
  );
  expect(cells[3]?.value).toBe('Adviser 1');
}, 60000);
