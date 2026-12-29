/** Reads a platform's fund list from an Excel or CSV file, in the browser. */
import type { WorkSheet } from 'xlsx';

import { spreadsheetSource } from '@/shared/formatting/csv';
import { readPlatformList, type PlatformList } from '@/shared/funds/platforms';

export const PLATFORM_FILE_TYPES = '.xlsx,.xls,.csv';
const FILE_MAX_BYTES = 10 * 1024 * 1024;
/** More lines than any platform has share classes. */
const ROWS_MAX = 10_000;

/** A sheet's cells as they read on screen; a linked cell reads as its link where that is a document. */
function cellsOf(sheet: WorkSheet, XLSX: typeof import('xlsx')): string[][] {
  if (!sheet['!ref']) return [];
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const rows: string[][] = [];
  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const row: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })] as
        { w?: string; v?: unknown; l?: { Target?: string } } | undefined;
      const text = cell ? String(cell.w ?? cell.v ?? '').trim() : '';
      const link = cell?.l?.Target ?? '';
      const isSheetLink =
        link.startsWith('https://') &&
        (/\.pdf\b/i.test(link) || /fact ?sheet|mdd|view|open|download|link|pdf/i.test(text));
      row.push(isSheetLink ? link : text);
    }
    rows.push(row);
  }
  return rows;
}

/** Every sheet of the file that holds a list, as one list: some platforms keep offshore funds apart. */
export async function readPlatformFile(file: File): Promise<PlatformList> {
  if (file.size > FILE_MAX_BYTES) throw new Error('The file is larger than 10 MB.');
  const XLSX = await import('xlsx');
  let sheets: WorkSheet[];
  try {
    const { data, type } = spreadsheetSource(new Uint8Array(await file.arrayBuffer()));
    const book = XLSX.read(data, { type, sheetRows: ROWS_MAX });
    sheets = book.SheetNames.map((name) => book.Sheets[name]);
  } catch {
    throw new Error('The file could not be opened. Use an Excel or CSV file.');
  }
  const lists = sheets
    .map((sheet) => readPlatformList(cellsOf(sheet, XLSX)))
    .filter((list): list is PlatformList => list !== null);
  if (lists.length === 0) {
    throw new Error('The file has no list with a fund name column and an ISIN column.');
  }
  const byIsin = new Map(lists.flatMap((list) => list.funds).map((fund) => [fund.isin, fund]));
  const refused = lists.flatMap((list) => list.refused);
  // Saving an empty list would take every fund off the platform.
  if (byIsin.size === 0) {
    const why = refused.length > 0 ? ` Line ${refused[0].line}: ${refused[0].reason}` : '';
    throw new Error(`No fund in the file could be read.${why}`);
  }
  return { funds: [...byIsin.values()], refused };
}
