/**
 * What every Navigate Wealth PDF a client downloads shares: the palette, the
 * logo, text the built-in fonts can draw, and the table style (an ink rule
 * above the head and the foot, a hairline under each row, a cell's second line
 * smaller and in its tone).
 *
 * The portfolio schedule (landscape) and the client report (portrait) draw
 * with it, each inside its own `Frame`. jsPDF and AutoTable are passed in by
 * the caller, which loads them only when the client asks for the file.
 */
import type { jsPDF } from 'jspdf';
import type { CellHookData, UserOptions } from 'jspdf-autotable';
import { BRAND_LOGO_LIGHT_PNG } from '@/shared/brand/brandLogoPng';

export type Doc = jsPDF & { lastAutoTable?: { finalY: number } };
export type AutoTable = (doc: jsPDF, options: UserOptions) => void;
export type Rgb = [number, number, number];

/** How a figure reads: short is red, covered green, warn amber. */
export type Tone = 'muted' | 'short' | 'covered' | 'warn';

export interface Cell {
  text: string;
  /** A second, smaller line. */
  sub?: string;
  tone?: Tone;
}

export interface Column {
  label: string;
  /** Share of the table's width. The columns of a table add up to 1. */
  width: number;
  align?: 'right';
}

export interface Table {
  title: string;
  /** e.g. "3 policies · R2,150 a month". */
  caption: string;
  columns: Column[];
  rows: Cell[][];
  /** Totals. Rows after the first are drawn lighter (e.g. "Your plan needs"). */
  foot: Cell[][];
}

/** Where on the page a document draws, in mm. */
export interface Frame {
  pageW: number;
  pageH: number;
  left: number;
  right: number;
  /** Where a table that runs over continues on the next page. */
  top: number;
  /** The rule above the footer. */
  foot: number;
}

export const INK: Rgb = [13, 22, 38];
export const BODY: Rgb = [47, 55, 71];
export const MUTED: Rgb = [94, 102, 118];
export const RULE: Rgb = [226, 221, 211];
export const HAIRLINE: Rgb = [236, 231, 222];
export const PAPER: Rgb = [246, 244, 239];
export const ON_INK: Rgb = [197, 202, 211];
export const ACCENT: Rgb = [109, 40, 217];
export const TONE: Record<Tone, Rgb> = {
  muted: MUTED,
  short: [185, 28, 28],
  covered: [21, 128, 61],
  warn: [146, 64, 14],
};

export const LOGO_RATIO = BRAND_LOGO_LIGHT_PNG.width / BRAND_LOGO_LIGHT_PNG.height;
export const LOGO = `data:image/png;base64,${BRAND_LOGO_LIGHT_PNG.base64}`;

/** The firm's line at the foot of every page. */
export const FSP_LINE =
  'Wealthfront (Pty) Ltd t/a Navigate Wealth is an authorised financial services provider, FSP 54606.';

/** The built-in PDF fonts cover Latin-1 only: swap the few characters they cannot draw. */
const SWAPS: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201c': '"',
  '\u201d': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2026': '...',
  '\u00a0': ' ',
  '\u202f': ' ',
  '\u2212': '-',
};
export function pdfText(value: string): string {
  return value.replace(
    /[\u2018\u2019\u201c\u201d\u2013\u2014\u2026\u00a0\u202f\u2212]/g,
    (c) => SWAPS[c] ?? c,
  );
}

export function setText(
  doc: jsPDF,
  size: number,
  color: Rgb,
  style: 'normal' | 'bold' = 'normal',
  font = 'helvetica',
) {
  doc.setFont(font, style);
  doc.setFontSize(size);
  doc.setTextColor(...color);
}

/** Loads jsPDF and AutoTable, on the click that asks for the file. */
export async function loadPdf(): Promise<{
  JsPdf: typeof import('jspdf').jsPDF;
  autoTable: AutoTable;
}> {
  const [{ jsPDF: JsPdf }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  return { JsPdf, autoTable: autoTable as AutoTable };
}

// ── Tables ──────────────────────────────────────────────────────────────────

/** A table cell as AutoTable takes it, carrying the model's second line and tone. */
interface RawCell {
  content: string;
  text: string;
  sub?: string;
  tone?: Tone;
}

const raw = (cell: Cell): RawCell => ({
  content: pdfText(cell.sub ? `${cell.text}\n${cell.sub}` : cell.text),
  text: pdfText(cell.text),
  sub: cell.sub ? pdfText(cell.sub) : undefined,
  tone: cell.tone,
});

/**
 * How many of a cell's wrapped lines belong to its first text. Counted by its
 * letters: wrapping the second line once more to count its lines used whatever
 * font was drawn last, and one line too many left out the first text, which is
 * a policy's name or an amount.
 */
function linesOfText(lines: string[], text: string): number {
  const letters = (words: string) => words.replace(/\s/g, '').length;
  let missing = letters(text) - letters(lines[0] ?? '');
  let count = 1;
  while (missing > 0 && count < lines.length) missing -= letters(lines[count++]);
  return count;
}

/** Draws a cell's second line smaller, in its tone, under the lines AutoTable drew. */
function subLine(doc: jsPDF, data: CellHookData, subSize: number) {
  const cell = data.cell.raw as RawCell | undefined;
  if (!cell?.sub || typeof cell !== 'object') return;
  const k = doc.internal.scaleFactor;
  const size = data.cell.styles.fontSize;
  const lineH = (size / k) * doc.getLineHeightFactor();
  const width = data.cell.width - data.cell.padding('horizontal');
  const mainLines = linesOfText(data.cell.text, cell.text);
  const baseline = data.cell.y + data.cell.padding('top') + (size / k) * 0.85 + mainLines * lineH;
  const right = data.cell.styles.halign === 'right';
  const toned = cell.tone && cell.tone !== 'muted';
  setText(doc, subSize, toned ? TONE[cell.tone!] : MUTED, toned ? 'bold' : 'normal');
  doc.text(
    doc.splitTextToSize(cell.sub, width),
    right
      ? data.cell.x + data.cell.width - data.cell.padding('right')
      : data.cell.x + data.cell.padding('left'),
    baseline,
    { align: right ? 'right' : 'left' },
  );
}

export interface TableStyle {
  /** Body text size in points. */
  fontSize: number;
  /** The heading over the table, in points. */
  titleSize: number;
}

export const LANDSCAPE_TABLE: TableStyle = { fontSize: 8.5, titleSize: 13 };
export const PORTRAIT_TABLE: TableStyle = { fontSize: 8, titleSize: 12 };

/**
 * Draws a table with its heading and caption from `startY`, inside `frame`.
 * Calls `onNewPage` when the table runs onto a new page, so the caller can
 * draw its running head. Returns where the next thing can start.
 */
export function drawTable(
  doc: Doc,
  autoTable: AutoTable,
  table: Table,
  startY: number,
  frame: Frame,
  onNewPage: () => void,
  style: TableStyle = LANDSCAPE_TABLE,
): number {
  const width = frame.right - frame.left;
  let top = startY;
  if (table.title) {
    setText(doc, style.titleSize, INK, 'normal', 'times');
    doc.text(pdfText(table.title), frame.left, startY + 4);
    setText(doc, 9, MUTED);
    if (table.caption) {
      doc.text(pdfText(table.caption), frame.right, startY + 4, { align: 'right' });
    }
    top = startY + 7;
  }

  const columnStyles = Object.fromEntries(
    table.columns.map((c, i) => [i, { cellWidth: c.width * width, halign: c.align ?? 'left' }]),
  ) as UserOptions['columnStyles'];
  let pageAtStart = doc.getNumberOfPages();
  const pad = { top: 2.4, bottom: 2.4, left: 2, right: 2 };

  autoTable(doc, {
    startY: top,
    margin: {
      left: frame.left,
      right: frame.pageW - frame.right,
      top: frame.top,
      bottom: frame.pageH - frame.foot + 4,
    },
    theme: 'plain',
    tableWidth: width,
    columnStyles,
    head: [table.columns.map((c) => pdfText(c.label).toUpperCase())],
    body: table.rows.map((row) => row.map(raw)) as unknown as UserOptions['body'],
    foot: table.foot.map((row) => row.map(raw)) as unknown as UserOptions['foot'],
    showFoot: 'lastPage',
    // A row's lines stay together: a policy's name and number on one page.
    rowPageBreak: 'avoid',
    styles: {
      font: 'helvetica',
      fontSize: style.fontSize,
      textColor: BODY,
      cellPadding: pad,
      lineColor: RULE,
      valign: 'top',
      overflow: 'linebreak',
    },
    headStyles: {
      fontSize: 6.5,
      fontStyle: 'bold',
      textColor: MUTED,
      fillColor: PAPER,
      valign: 'bottom',
    },
    footStyles: { fontStyle: 'bold', textColor: INK },
    didParseCell: (data) => {
      const align = table.columns[data.column.index]?.align;
      if (align) {
        data.cell.styles.halign = align;
        // A figure set right needs air before a column set left.
        data.cell.styles.cellPadding = { ...pad, right: 5 };
      }
      const cell = data.cell.raw as RawCell | undefined;
      if (data.section === 'body' && data.column.index === 0) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = INK;
      }
      if (cell && typeof cell === 'object' && cell.tone === 'muted') {
        data.cell.styles.textColor = MUTED;
      }
      if (data.section === 'foot' && data.row.index > 0) {
        data.cell.styles.fontStyle = 'normal';
        data.cell.styles.fillColor = [251, 250, 247];
      }
    },
    willDrawCell: (data) => {
      const cell = data.cell.raw as RawCell | undefined;
      if (cell && typeof cell === 'object' && cell.sub) {
        // Hide the second line from AutoTable; subLine draws it.
        const own = linesOfText(data.cell.text, cell.text);
        data.cell.text = data.cell.text.map((line, i) => (i < own ? line : ''));
      }
    },
    didDrawCell: (data) => {
      // Rules: ink above the head and the foot, a hairline under each row.
      const { x, y, width: w, height } = data.cell;
      if (data.section === 'head') {
        doc.setDrawColor(...INK);
        doc.setLineWidth(0.4);
        doc.line(x, y, x + w, y);
        doc.setDrawColor(185, 178, 164);
        doc.setLineWidth(0.25);
        doc.line(x, y + height, x + w, y + height);
      } else {
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.2);
        doc.line(x, y + height, x + w, y + height);
        if (data.section === 'foot' && data.row.index === 0) {
          doc.setDrawColor(...INK);
          doc.setLineWidth(0.4);
          doc.line(x, y, x + w, y);
        }
      }
      subLine(doc, data, 7);
    },
    didDrawPage: () => {
      if (doc.getNumberOfPages() > pageAtStart) {
        pageAtStart = doc.getNumberOfPages();
        onNewPage();
      }
    },
  });
  return (doc.lastAutoTable?.finalY ?? startY) + 8;
}

/** Small bulleted notes, in one column or across several. Returns the bottom. */
export function notes(doc: jsPDF, lines: string[], y: number, columns: number, frame: Frame) {
  const gap = 8;
  const colW = (frame.right - frame.left - gap * (columns - 1)) / columns;
  setText(doc, 7.5, MUTED);
  let bottom = y;
  lines.forEach((line, i) => {
    const col = i % columns;
    const x = frame.left + col * (colW + gap);
    const rowY = columns === 1 ? bottom : y;
    const wrapped = doc.splitTextToSize(pdfText(line), colW - 3);
    doc.setFillColor(140, 133, 119);
    doc.circle(x + 0.6, rowY - 1, 0.35, 'F');
    doc.text(wrapped, x + 3, rowY);
    bottom = Math.max(bottom, rowY + wrapped.length * 3.4 + (columns === 1 ? 1.2 : 0));
  });
  return bottom;
}
