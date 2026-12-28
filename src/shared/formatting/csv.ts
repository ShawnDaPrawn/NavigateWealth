/**
 * CSV files, written and read. The practice opens the ones the app writes in a
 * spreadsheet (the client list, the audit trail, a call list), and what people
 * type about themselves ends up in them: every file is written here, on the
 * server too.
 */
type CsvValue = string | number | null | undefined;

/** Excel reads a file as UTF-8 only with this in front; without it "André" opens as "AndrÃ©". */
export const UTF8_MARK = '\uFEFF';

/** A text that a spreadsheet would run as a formula gets an apostrophe. */
function cell(value: CsvValue): string {
  if (typeof value === 'number') return String(value);
  const text = value ?? '';
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(rows: readonly (readonly CsvValue[])[]): string {
  return rows.map((row) => row.map(cell).join(',')).join('\n');
}

/** Split CSV text into rows of cells, honouring quotes and embedded newlines. */
export function parseCsv(text: string): string[][] {
  return [...csvRows(text, csvDelimiter(text))];
}

/** Excel with South African settings puts semicolons between the cells. */
export function csvDelimiter(text: string): ',' | ';' {
  const first = text.split('\n', 1)[0];
  return (first.match(/;/g) ?? []).length > (first.match(/,/g) ?? []).length ? ';' : ',';
}

export function* csvRows(text: string, delimiter: string): Generator<string[]> {
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const finish = (): string[] | null => {
    row.push(cell);
    cell = '';
    const done = row;
    row = [];
    return done.some((c) => c.trim()) ? done : null;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      const done = finish();
      if (done) yield done;
    } else cell += ch;
  }
  const tail = finish();
  if (tail) yield tail;
}

/**
 * What to hand `XLSX.read` for a file. Google Sheets and most systems save a CSV
 * as UTF-8 without the mark, and the library then reads "André" as "AndrÃ©".
 */
export function spreadsheetSource(bytes: Uint8Array): {
  data: string | Uint8Array;
  type: 'string' | 'array';
} {
  const isZippedWorkbook = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isZippedWorkbook) {
    try {
      const data = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return { data, type: 'string' };
    } catch {
      // An older workbook, or a CSV in the Windows alphabet.
    }
  }
  return { data: bytes, type: 'array' };
}
