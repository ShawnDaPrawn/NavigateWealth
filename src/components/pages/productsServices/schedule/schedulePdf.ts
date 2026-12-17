/**
 * Draws the portfolio schedule (`scheduleModel.ts`) as a landscape A4 PDF:
 * a summary page, then one page per kind of product, each table on its own.
 *
 * jsPDF and AutoTable load only when the client asks for the file. The
 * summary is drawn last, on the first page, so it can name the page each
 * area's tables actually start on after any table has run over.
 */
import type { jsPDF } from 'jspdf';
import type { CellHookData, UserOptions } from 'jspdf-autotable';
import { BRAND_LOGO_LIGHT_PNG } from '@/shared/brand/brandLogoPng';
import type { Card, Cell, Schedule, Table, Tone } from './scheduleModel';

type Doc = jsPDF & { lastAutoTable?: { finalY: number } };
type AutoTable = (doc: jsPDF, options: UserOptions) => void;
type Rgb = [number, number, number];

const W = 297;
const H = 210;
const LEFT = 14;
const RIGHT = W - 14;
const WIDTH = RIGHT - LEFT;
const FOOT = H - 13;

const INK: Rgb = [13, 22, 38];
const BODY: Rgb = [47, 55, 71];
const MUTED: Rgb = [94, 102, 118];
const RULE: Rgb = [226, 221, 211];
const PAPER: Rgb = [246, 244, 239];
const ON_INK: Rgb = [197, 202, 211];
const TONE: Record<Tone, Rgb> = {
  muted: MUTED,
  short: [185, 28, 28],
  covered: [21, 128, 61],
  warn: [146, 64, 14],
};

const LOGO_RATIO = BRAND_LOGO_LIGHT_PNG.width / BRAND_LOGO_LIGHT_PNG.height;
const LOGO = `data:image/png;base64,${BRAND_LOGO_LIGHT_PNG.base64}`;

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
};
export function pdfText(value: string): string {
  return value.replace(
    /[\u2018\u2019\u201c\u201d\u2013\u2014\u2026\u00a0\u202f]/g,
    (c) => SWAPS[c] ?? c,
  );
}

/** A table cell as AutoTable takes it, carrying the model's second line and tone. */
interface RawCell {
  content: string;
  sub?: string;
  tone?: Tone;
}

const raw = (cell: Cell): RawCell => ({
  content: pdfText(cell.sub ? `${cell.text}\n${cell.sub}` : cell.text),
  sub: cell.sub ? pdfText(cell.sub) : undefined,
  tone: cell.tone,
});

function setText(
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

// ── Running head and foot ───────────────────────────────────────────────────

function sectionHead(doc: jsPDF, title: string, s: Schedule) {
  setText(doc, 20, INK, 'normal', 'times');
  doc.text(pdfText(title), LEFT, 21);
  setText(doc, 9, MUTED);
  doc.text(pdfText(`${s.clientName}  ·  As at ${s.asAt}`), LEFT, 27);
  const h = 9;
  doc.addImage(LOGO, 'PNG', RIGHT - h * LOGO_RATIO, 13, h * LOGO_RATIO, h);
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.6);
  doc.line(LEFT, 31, RIGHT, 31);
}

function foot(doc: jsPDF, s: Schedule, title: string, page: number, pages: number) {
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.25);
  doc.line(LEFT, FOOT, RIGHT, FOOT);
  setText(doc, 7, MUTED);
  doc.text(
    pdfText(
      `Wealthfront (Pty) Ltd t/a Navigate Wealth is an authorised financial services provider, FSP 54606. Prepared for ${s.clientName} only.`,
    ),
    LEFT,
    FOOT + 4.5,
  );
  doc.text(pdfText(`Portfolio schedule · ${title} · Page ${page} of ${pages}`), RIGHT, FOOT + 4.5, {
    align: 'right',
  });
}

// ── Tables ──────────────────────────────────────────────────────────────────

/** Draws a cell's second line smaller, in its tone, under the lines AutoTable drew. */
function subLine(doc: jsPDF, data: CellHookData, subSize: number) {
  const cell = data.cell.raw as RawCell | undefined;
  if (!cell?.sub || typeof cell !== 'object') return;
  const k = doc.internal.scaleFactor;
  const size = data.cell.styles.fontSize;
  const lineH = (size / k) * doc.getLineHeightFactor();
  const width = data.cell.width - data.cell.padding('horizontal');
  doc.setFontSize(size);
  const subLines = doc.splitTextToSize(cell.sub, width).length;
  const mainLines = data.cell.text.length - subLines;
  const baseline = data.cell.y + data.cell.padding('top') + (size / k) * 0.85 + mainLines * lineH;
  const right = data.cell.styles.halign === 'right';
  setText(
    doc,
    subSize,
    cell.tone && cell.tone !== 'muted' ? TONE[cell.tone] : MUTED,
    cell.tone && cell.tone !== 'muted' ? 'bold' : 'normal',
  );
  doc.text(
    doc.splitTextToSize(cell.sub, width),
    right
      ? data.cell.x + data.cell.width - data.cell.padding('right')
      : data.cell.x + data.cell.padding('left'),
    baseline,
    {
      align: right ? 'right' : 'left',
    },
  );
}

function drawTable(
  doc: Doc,
  autoTable: AutoTable,
  table: Table,
  startY: number,
  onNewPage: () => void,
): number {
  setText(doc, 13, INK, 'normal', 'times');
  doc.text(pdfText(table.title), LEFT, startY + 4);
  setText(doc, 9, MUTED);
  doc.text(pdfText(table.caption), RIGHT, startY + 4, { align: 'right' });

  const columnStyles = Object.fromEntries(
    table.columns.map((c, i) => [i, { cellWidth: c.width * WIDTH, halign: c.align ?? 'left' }]),
  ) as UserOptions['columnStyles'];
  let pageAtStart = doc.getNumberOfPages();

  autoTable(doc, {
    startY: startY + 7,
    margin: { left: LEFT, right: W - RIGHT, top: 37, bottom: H - FOOT + 4 },
    theme: 'plain',
    tableWidth: WIDTH,
    columnStyles,
    head: [table.columns.map((c) => pdfText(c.label).toUpperCase())],
    body: table.rows.map((row) => row.map(raw)) as unknown as UserOptions['body'],
    foot: table.foot.map((row) => row.map(raw)) as unknown as UserOptions['foot'],
    showFoot: 'lastPage',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      textColor: BODY,
      cellPadding: { top: 2.4, bottom: 2.4, left: 2, right: 2 },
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
        data.cell.styles.cellPadding = { top: 2.4, bottom: 2.4, left: 2, right: 5 };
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
        doc.setFontSize(data.cell.styles.fontSize);
        const width = data.cell.width - data.cell.padding('horizontal');
        const n = doc.splitTextToSize(cell.sub, width).length;
        // Hide the second line from AutoTable; subLine draws it.
        data.cell.text = [
          ...data.cell.text.slice(0, data.cell.text.length - n),
          ...Array(n).fill(''),
        ];
      }
    },
    didDrawCell: (data) => {
      // Rules: ink above the head and the foot, a hairline under each row.
      const { x, y, width, height } = data.cell;
      if (data.section === 'head') {
        doc.setDrawColor(...INK);
        doc.setLineWidth(0.4);
        doc.line(x, y, x + width, y);
        doc.setDrawColor(185, 178, 164);
        doc.setLineWidth(0.25);
        doc.line(x, y + height, x + width, y + height);
      } else {
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.2);
        doc.line(x, y + height, x + width, y + height);
        if (data.section === 'foot' && data.row.index === 0) {
          doc.setDrawColor(...INK);
          doc.setLineWidth(0.4);
          doc.line(x, y, x + width, y);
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

function notes(doc: jsPDF, lines: string[], y: number, columns: number) {
  const gap = 8;
  const colW = (WIDTH - gap * (columns - 1)) / columns;
  setText(doc, 7.5, MUTED);
  let bottom = y;
  lines.forEach((line, i) => {
    const col = i % columns;
    const x = LEFT + col * (colW + gap);
    const rowY = columns === 1 ? bottom : y;
    const wrapped = doc.splitTextToSize(pdfText(line), colW - 3);
    doc.setFillColor(140, 133, 119);
    doc.circle(x + 0.6, rowY - 1, 0.35, 'F');
    doc.text(wrapped, x + 3, rowY);
    bottom = Math.max(bottom, rowY + wrapped.length * 3.4 + (columns === 1 ? 1.2 : 0));
  });
  return bottom;
}

// ── Summary ─────────────────────────────────────────────────────────────────

function card(doc: jsPDF, c: Card, page: number, x: number, y: number, w: number, h: number) {
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, 2, 2, 'S');
  const pad = 5;
  setText(doc, 15, INK, 'normal', 'times');
  doc.text(pdfText(c.title), x + pad, y + 9);
  setText(doc, 8, MUTED);
  doc.text(`Page ${page}`, x + w - pad, y + 9, { align: 'right' });
  let rowY = y + 14;
  for (const [label, value] of c.facts) {
    doc.setDrawColor(236, 231, 222);
    doc.line(x + pad, rowY, x + w - pad, rowY);
    setText(doc, 8.5, BODY);
    doc.text(pdfText(label), x + pad, rowY + 4.6);
    setText(doc, 8.5, INK, 'bold');
    const fitted = doc.splitTextToSize(pdfText(value), w - pad * 2 - 24)[0] ?? '';
    doc.text(fitted, x + w - pad, rowY + 4.6, { align: 'right' });
    rowY += 7;
  }
  doc.setDrawColor(236, 231, 222);
  doc.line(x + pad, rowY, x + w - pad, rowY);
  const tone = c.verdict.tone ?? 'muted';
  setText(doc, 8.5, TONE[tone], tone === 'muted' ? 'normal' : 'bold');
  doc.text(pdfText(c.verdict.text), x + pad, rowY + 5);
  if (c.verdict.sub) {
    setText(doc, 8, BODY);
    const lines = doc.splitTextToSize(pdfText(c.verdict.sub), w - pad * 2).slice(0, 3);
    doc.text(lines, x + pad, rowY + 9.2);
  }
}

function summary(doc: jsPDF, s: Schedule, pageOf: (section: number) => number, pages: number) {
  const logoH = 12;
  doc.addImage(LOGO, 'PNG', LEFT, 13, logoH * LOGO_RATIO, logoH);
  setText(doc, 20, INK, 'normal', 'times');
  doc.text('Portfolio schedule', RIGHT, 19.5, { align: 'right' });
  setText(doc, 10, INK);
  doc.text(pdfText(`As at ${s.asAt}`), RIGHT, 25.5, { align: 'right' });
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.6);
  doc.line(LEFT, 31, RIGHT, 31);

  setText(doc, 28, INK, 'normal', 'times');
  doc.text(pdfText(s.clientName), LEFT, 45);
  setText(doc, 11, BODY);
  doc.text(
    `Every policy Navigate Wealth looks after for you, as we hold it today. ${pages} pages.`,
    LEFT,
    52,
  );

  // The band: what the client holds and pays, across every page.
  const bandY = 58;
  const bandH = 19;
  doc.setFillColor(...INK);
  doc.roundedRect(LEFT, bandY, WIDTH, bandH, 2, 2, 'F');
  const cellW = WIDTH / s.band.length;
  s.band.forEach(([label, value], i) => {
    const x = LEFT + i * cellW;
    if (i > 0) {
      doc.setDrawColor(...BODY);
      doc.setLineWidth(0.25);
      doc.line(x, bandY + 3, x, bandY + bandH - 3);
    }
    setText(doc, 6.5, ON_INK, 'bold');
    doc.text(pdfText(label).toUpperCase(), x + 5, bandY + 7);
    setText(doc, 14, [255, 255, 255]);
    doc.text(pdfText(value), x + 5, bandY + 14.5);
  });

  const cardsY = 84;
  const gap = 5;
  const n = Math.max(s.cards.length, 1);
  const cardW = (WIDTH - gap * (n - 1)) / n;
  const cardH = 66;
  s.cards.forEach((c, i) =>
    card(doc, c, pageOf(c.section), LEFT + i * (cardW + gap), cardsY, cardW, cardH),
  );

  notes(doc, s.notes, (s.cards.length ? cardsY + cardH : cardsY) + 9, 1);
}

// ── The document ────────────────────────────────────────────────────────────

export async function buildSchedulePdf(s: Schedule): Promise<jsPDF> {
  const [{ jsPDF: JsPdf }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc: Doc = new JsPdf({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  doc.setProperties({
    title: pdfText(`Portfolio schedule, ${s.clientName}`),
    subject: pdfText(`As at ${s.asAt}`),
    author: 'Navigate Wealth',
  });

  // Page 1 is the summary, drawn last. Each section starts a page.
  const titles: string[] = ['Summary'];
  const startPage: number[] = [];
  s.sections.forEach((section, i) => {
    doc.addPage();
    startPage[i] = doc.getNumberOfPages();
    titles[startPage[i] - 1] = section.title;
    sectionHead(doc, section.title, s);
    const continued = () => {
      titles[doc.getNumberOfPages() - 1] = section.title;
      sectionHead(doc, `${section.title} (continued)`, s);
    };
    let y = 37;
    for (const table of section.tables) {
      if (y > FOOT - 40) {
        doc.addPage();
        continued();
        y = 37;
      }
      y = drawTable(doc, autoTable as AutoTable, table, y, continued);
    }
    const needed = section.notes.length > 0 ? 14 : 0;
    if (y + needed > FOOT - 3) {
      doc.addPage();
      continued();
      y = 41;
    }
    notes(doc, section.notes, y + 1, Math.min(section.notes.length, 3));
  });

  const pages = doc.getNumberOfPages();
  doc.setPage(1);
  summary(doc, s, (section) => startPage[section] ?? 1, pages);
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    foot(doc, s, titles[page - 1] ?? 'Summary', page, pages);
  }
  return doc;
}
