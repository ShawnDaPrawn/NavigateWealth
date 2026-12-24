// @vitest-environment node
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { expect, it } from 'vitest';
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
