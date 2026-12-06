/**
 * Registers as Excel. The sheet is built from the same column definitions as
 * the screen, so a register and its download cannot disagree.
 *
 * `buildRegisterSheet` is pure (and tested); `writeRegistersWorkbook` turns
 * sheets into a branded workbook with exceljs, loaded only when someone
 * downloads.
 */
import {
  giftTotals,
  GIFT_LIMIT_RAND,
  parseRand,
  type RegisterColumn,
  type RegisterDefinition,
  type RegisterEntry,
} from '../../../../../shared/compliance';

export const FIRM_LINE = 'Wealthfront (Pty) Ltd t/a Navigate Wealth, FSP 54606';

export type SheetCell = string | number | Date | null;
export type SheetColumnKind = 'text' | 'long' | 'date' | 'money' | 'number' | 'status';

export interface SheetColumn {
  header: string;
  kind: SheetColumnKind;
  /** Character width of the column. */
  width: number;
}

export interface RegisterSheet {
  /** The worksheet tab: at most 31 characters, none of \ / ? * [ ] : */
  sheetName: string;
  title: string;
  basis: string;
  /** "Downloaded 29 Nov 2026 · 12 entries" */
  meta: string;
  columns: SheetColumn[];
  rows: SheetCell[][];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function sheetName(name: string, taken: ReadonlySet<string> = new Set()): string {
  const base =
    name
      .replace(/[\\/?*[\]:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31) || 'Register';
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; n < 100; n += 1) {
    const suffix = ` ${n}`;
    const candidate = base.slice(0, 31 - suffix.length) + suffix;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return base;
}

/** A YYYY-MM-DD value as a real date (UTC midnight), so Excel can sort and filter it. */
function toDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

function cell(column: RegisterColumn, raw: string | undefined): SheetCell {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  if (column.type === 'date') return toDate(value) ?? value;
  if (column.type === 'money') return /\d/.test(value) ? parseRand(value) : value;
  if (column.type === 'number') {
    const n = Number(value.replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : value;
  }
  return value;
}

const kindOf = (column: RegisterColumn): SheetColumnKind =>
  column.type === 'choice' ? 'text' : column.type;

function width(header: string, kind: SheetColumnKind, values: SheetCell[]): number {
  if (kind === 'date') return 14;
  if (kind === 'money') return Math.max(14, header.length + 2);
  const longest = values.reduce<number>(
    (max, v) => Math.max(max, v == null ? 0 : String(v).length),
    header.length,
  );
  return Math.min(kind === 'long' ? 60 : 42, Math.max(12, longest + 3));
}

export function buildRegisterSheet(
  definition: RegisterDefinition,
  entries: readonly RegisterEntry[],
  options: { exportedOn: string; year?: string; taken?: ReadonlySet<string> },
): RegisterSheet {
  const rows: SheetCell[][] = entries.map((entry) =>
    definition.columns.map((column) => cell(column, entry.values[column.key])),
  );
  const columns: SheetColumn[] = definition.columns.map((column, index) => ({
    header: column.label,
    kind: kindOf(column),
    width: width(
      column.label,
      kindOf(column),
      rows.map((r) => r[index]),
    ),
  }));

  // The gifts register carries its running total, as it does on screen.
  if (definition.id === 'gifts') {
    const totals = giftTotals(entries);
    columns.push({ header: 'Total this year', kind: 'money', width: 18 });
    columns.push({ header: 'Over the yearly limit', kind: 'status', width: 22 });
    entries.forEach((entry, i) => {
      const total = totals[entry.id] ?? 0;
      rows[i].push(total, total > GIFT_LIMIT_RAND ? 'Over the limit' : 'Within the limit');
    });
  }

  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(options.exportedOn);
  const exported = m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : options.exportedOn;
  const count = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
  const scope = options.year && options.year !== 'all' ? ` for ${options.year}` : '';

  return {
    sheetName: sheetName(definition.name, options.taken),
    title: /register/i.test(definition.name) ? definition.name : `${definition.name} register`,
    basis: `${FIRM_LINE} · ${definition.basis}`,
    meta:
      `Downloaded ${exported} · ${count}${scope}` +
      (definition.source === 'reports'
        ? ' · built from finalised risk reports'
        : definition.source === 'entities'
          ? ' · built from the company and trust records as they stood at download'
          : ''),
    columns,
    rows,
  };
}

/** Row numbers of the fixed parts of every sheet. */
export const SHEET_HEADER_ROW = 6;

const INK = 'FF14161F';
const VIOLET = 'FF4B2BBF';
const WHITE = 'FFFFFFFF';
const MUTED = 'FF6B7280';
const BAND = 'FFF7F6F2';
const LINE = 'FFE5E2DA';

const STATUS_FILL: Record<'warn' | 'bad' | 'ok', { fill: string; text: string }> = {
  warn: { fill: 'FFFEF3C7', text: 'FF92400E' },
  bad: { fill: 'FFFEE2E2', text: 'FF991B1B' },
  ok: { fill: 'FFDCFCE7', text: 'FF166534' },
};

/** One workbook with a sheet per register, in the house style. */
export async function writeRegistersWorkbook(
  sheets: readonly RegisterSheet[],
  statusTone: (value: string) => string,
): Promise<ArrayBuffer> {
  const ExcelJS = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Navigate Wealth';
  workbook.company = 'Navigate Wealth';
  workbook.created = new Date();

  for (const sheet of sheets) {
    const ws = workbook.addWorksheet(sheet.sheetName, {
      properties: { tabColor: { argb: VIOLET } },
      views: [{ state: 'frozen', ySplit: SHEET_HEADER_ROW, showGridLines: false }],
      pageSetup: {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        printTitlesRow: `${SHEET_HEADER_ROW}:${SHEET_HEADER_ROW}`,
      },
    });
    const columnCount = Math.max(sheet.columns.length, 1);
    const solid = (argb: string) =>
      ({ type: 'pattern', pattern: 'solid', fgColor: { argb } }) as const;

    const titles: Array<
      [string, { bold?: boolean; size: number; color: string; fill: string; height: number }]
    > = [
      ['Navigate Wealth', { bold: true, size: 16, color: WHITE, fill: INK, height: 30 }],
      [sheet.title, { bold: true, size: 14, color: INK, fill: WHITE, height: 24 }],
      [sheet.basis, { size: 10, color: MUTED, fill: WHITE, height: 18 }],
      [sheet.meta, { size: 10, color: MUTED, fill: WHITE, height: 18 }],
      ['', { size: 4, color: WHITE, fill: VIOLET, height: 5 }],
    ];
    titles.forEach(([text, style], index) => {
      const rowNumber = index + 1;
      ws.mergeCells(rowNumber, 1, rowNumber, columnCount);
      const c = ws.getCell(rowNumber, 1);
      c.value = text;
      c.font = { bold: style.bold, size: style.size, color: { argb: style.color } };
      c.fill = solid(style.fill);
      c.alignment = { vertical: 'middle', horizontal: 'left' };
      ws.getRow(rowNumber).height = style.height;
    });

    const header = ws.getRow(SHEET_HEADER_ROW);
    header.height = 26;
    sheet.columns.forEach((column, index) => {
      const c = header.getCell(index + 1);
      c.value = column.header;
      c.font = { bold: true, size: 10, color: { argb: WHITE } };
      c.fill = solid(INK);
      c.alignment = {
        vertical: 'middle',
        horizontal: column.kind === 'money' || column.kind === 'number' ? 'right' : 'left',
        wrapText: true,
      };
      ws.getColumn(index + 1).width = column.width;
    });

    sheet.rows.forEach((values, rowIndex) => {
      const row = ws.getRow(SHEET_HEADER_ROW + 1 + rowIndex);
      sheet.columns.forEach((column, index) => {
        const c = row.getCell(index + 1);
        const value = values[index] ?? null;
        c.value = value;
        c.font = { size: 10, color: { argb: INK } };
        c.fill = solid(rowIndex % 2 ? BAND : WHITE);
        c.border = { bottom: { style: 'thin', color: { argb: LINE } } };
        c.alignment = {
          vertical: 'top',
          horizontal: typeof value === 'number' ? 'right' : 'left',
          wrapText: column.kind === 'long' || column.kind === 'text',
        };
        if (value instanceof Date) c.numFmt = 'dd mmm yyyy';
        else if (column.kind === 'money' && typeof value === 'number') c.numFmt = '"R" #,##0.00';
        if (column.kind === 'status' && typeof value === 'string') {
          const tone = statusTone(value);
          const palette =
            tone === 'warn' || tone === 'bad' || tone === 'ok' ? STATUS_FILL[tone] : null;
          if (palette) {
            c.fill = solid(palette.fill);
            c.font = { size: 10, bold: true, color: { argb: palette.text } };
          }
        }
      });
    });

    if (sheet.rows.length === 0) {
      const rowNumber = SHEET_HEADER_ROW + 1;
      ws.mergeCells(rowNumber, 1, rowNumber, columnCount);
      const c = ws.getCell(rowNumber, 1);
      c.value = 'No entries. An empty register is still a register.';
      c.font = { italic: true, size: 10, color: { argb: MUTED } };
    }

    ws.autoFilter = {
      from: { row: SHEET_HEADER_ROW, column: 1 },
      to: { row: SHEET_HEADER_ROW + Math.max(sheet.rows.length, 0), column: columnCount },
    };
    ws.headerFooter.oddFooter = `&L${sheet.title}&RPage &P of &N`;
  }

  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}

/** Hand a workbook to the browser as a download. */
export function saveWorkbook(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function registerFilename(name: string, exportedOn: string, year?: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const scope = year && year !== 'all' ? ` ${year}` : '';
  return `Navigate Wealth ${safe} register${scope} ${exportedOn}.xlsx`.replace(
    /register register/i,
    'register',
  );
}
