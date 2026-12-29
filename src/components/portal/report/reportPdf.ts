/**
 * Draws the client report (`reportModel.ts`) as a portrait A4 PDF: a cover,
 * the plan at a glance, then one section a page onwards.
 *
 * The sections are drawn first, from page 3, so the cover's contents and the
 * at-a-glance table can name the page each section really starts on after
 * any table has run over. Then pages 1 and 2 are drawn, then every footer.
 */
import type { jsPDF } from 'jspdf';
import {
  ACCENT,
  BODY,
  FSP_LINE,
  HAIRLINE,
  INK,
  LOGO,
  LOGO_RATIO,
  MUTED,
  ON_INK,
  PAPER,
  PORTRAIT_TABLE,
  RULE,
  TONE,
  drawTable,
  loadPdf,
  notes,
  setText,
  type AutoTable,
  type Cell,
  type Doc,
  type Frame,
} from '@/utils/pdf/brandPdf';
import { drawsAnyText, pdfLetters } from '@/shared/formatting/pdfLetters';
import type { Bar, Block, Report, ReportPage, Stat } from './reportModel';

const W = 210;
const H = 297;
const LEFT = 18;
const RIGHT = W - 18;
const WIDTH = RIGHT - LEFT;
const FOOT = H - 14;
const TOP = 30;
const FRAME: Frame = { pageW: W, pageH: H, left: LEFT, right: RIGHT, top: TOP, foot: FOOT };

// ── Running head and foot ───────────────────────────────────────────────────

function runningHead(doc: jsPDF, r: Report) {
  setText(doc, 8, MUTED);
  doc.text(pdfLetters(`Financial plan report  ·  ${r.clientName}`), LEFT, 16);
  doc.text(pdfLetters(`Generated ${r.asAt}`), RIGHT, 16, { align: 'right' });
  const h = 7;
  doc.addImage(LOGO, 'PNG', LEFT, 6.5, h * LOGO_RATIO * 0.8, h * 0.8);
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.5);
  doc.line(LEFT, 19.5, RIGHT, 19.5);
}

/** The section's number, title and lead. Returns where its content starts. */
function sectionTitle(doc: jsPDF, kicker: string, title: string, lead: string): number {
  setText(doc, 7.5, ACCENT, 'bold');
  doc.text(pdfLetters(kicker).toUpperCase(), LEFT, 31);
  setText(doc, 22, INK, 'normal', 'times');
  doc.text(pdfLetters(title), LEFT, 41);
  setText(doc, 10, BODY);
  const lines = doc.splitTextToSize(pdfLetters(lead), WIDTH * 0.85);
  doc.text(lines, LEFT, 48.5);
  return 48.5 + lines.length * 4.6 + 5;
}

function foot(doc: jsPDF, r: Report, title: string, page: number, pages: number) {
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.25);
  doc.line(LEFT, FOOT, RIGHT, FOOT);
  setText(doc, 6.5, MUTED);
  doc.text(pdfLetters(`${FSP_LINE} Prepared for ${r.clientName} only.`), LEFT, FOOT + 4.5);
  doc.text(pdfLetters(`${title} · Page ${page} of ${pages}`), RIGHT, FOOT + 8.5, {
    align: 'right',
  });
}

// ── Blocks ──────────────────────────────────────────────────────────────────

function stats(doc: jsPDF, items: Stat[], y: number): number {
  const h = 21;
  const w = WIDTH / items.length;
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.3);
  doc.roundedRect(LEFT, y, WIDTH, h, 1.5, 1.5, 'S');
  items.forEach((s, i) => {
    const x = LEFT + i * w;
    if (i > 0) {
      doc.setDrawColor(...HAIRLINE);
      doc.line(x, y, x, y + h);
    }
    setText(doc, 6.5, MUTED, 'bold');
    doc.text(pdfLetters(s.label).toUpperCase(), x + 4, y + 6);
    setText(doc, 13, INK);
    doc.text(doc.splitTextToSize(pdfLetters(s.value), w - 7)[0] ?? '', x + 4, y + 12.5);
    if (s.sub) {
      const toned = s.tone && s.tone !== 'muted';
      setText(doc, 7.5, toned ? TONE[s.tone!] : MUTED, toned ? 'bold' : 'normal');
      doc.text(doc.splitTextToSize(pdfLetters(s.sub), w - 7)[0] ?? '', x + 4, y + 17.5);
    }
  });
  return y + h + 7;
}

function heading(doc: jsPDF, text: string, caption: string | undefined, y: number): number {
  setText(doc, 12, INK, 'normal', 'times');
  doc.text(pdfLetters(text), LEFT, y + 4);
  if (caption) {
    setText(doc, 8.5, MUTED);
    doc.text(pdfLetters(caption), RIGHT, y + 4, { align: 'right' });
  }
  return y + 9;
}

function paragraphs(doc: jsPDF, items: string[], y: number): number {
  setText(doc, 9.5, BODY);
  let at = y;
  for (const p of items) {
    const lines = doc.splitTextToSize(pdfLetters(p), WIDTH);
    doc.text(lines, LEFT, at + 3);
    at += lines.length * 4.4 + 2.5;
  }
  return at + 3;
}

function points(doc: jsPDF, items: Array<{ lead: string; text: string }>, y: number): number {
  let at = y;
  items.forEach((p) => {
    doc.setFillColor(...ACCENT);
    doc.circle(LEFT + 1, at + 1.9, 0.8, 'F');
    setText(doc, 10, INK, 'bold');
    const lead = doc.splitTextToSize(pdfLetters(p.lead), WIDTH - 6);
    doc.text(lead, LEFT + 5, at + 3);
    at += lead.length * 4.6;
    if (p.text) {
      setText(doc, 10, BODY);
      const rest = doc.splitTextToSize(pdfLetters(p.text), WIDTH - 6);
      doc.text(rest, LEFT + 5, at + 3);
      at += rest.length * 4.6;
    }
    at += 3;
  });
  return at + 2;
}

function bars(doc: jsPDF, items: Bar[], y: number): number {
  const labelW = 46;
  const valueW = 30;
  const track = WIDTH - labelW - valueW;
  const max = Math.max(...items.map((b) => b.value), 1);
  let at = y;
  for (const b of items) {
    setText(doc, 9, BODY);
    doc.text(pdfLetters(b.label), LEFT, at + 4);
    doc.setFillColor(239, 235, 227);
    doc.rect(LEFT + labelW, at + 1, track, 4, 'F');
    doc.setFillColor(...(b.tone ? TONE[b.tone] : INK));
    doc.rect(LEFT + labelW, at + 1, Math.max((b.value / max) * track, 0.5), 4, 'F');
    setText(doc, 9, INK, 'bold');
    doc.text(pdfLetters(b.text), RIGHT, at + 4, { align: 'right' });
    at += 8;
  }
  return at + 4;
}

/** From here on a table is long: it may start low on a page and run on. */
const LONG_TABLE = 70;

/** A row is as tall as its cell with the most lines. */
const rowHeight = (row: Cell[]) =>
  5 + 3.4 * Math.max(...row.map((c) => `${c.text}${c.sub ? `\n${c.sub}` : ''}`.split('\n').length));

/** Roughly how tall a block is, to keep it off the foot of a page. */
function heightOf(doc: jsPDF, block: Block): number {
  const lines = (text: string, size: number) => {
    doc.setFontSize(size);
    return doc.splitTextToSize(pdfLetters(text), WIDTH).length;
  };
  switch (block.kind) {
    case 'stats':
      return 28;
    case 'table':
      // The heading, the head row, a row each and the totals; a long table may start
      // lower and run on, but never leaves its head alone at the foot of a page.
      return Math.min(
        [...block.table.rows, ...block.table.foot].reduce((h, row) => h + rowHeight(row), 18),
        LONG_TABLE,
      );
    case 'bars':
      return 13 + block.bars.length * 8;
    case 'notes':
      return block.notes.reduce((h, n) => h + lines(n, 7.5) * 3.4 + 1.2, 2);
    case 'text':
      return (
        (block.heading ? 9 : 0) +
        block.paragraphs.reduce((h, p) => h + lines(p, 9.5) * 4.4 + 2.5, 3)
      );
    case 'points':
      return block.points.reduce((h, p) => h + (lines(p.lead, 10) + lines(p.text, 10)) * 4.6, 8);
  }
}

function drawBlock(
  doc: Doc,
  autoTable: AutoTable,
  block: Block,
  y: number,
  continued: () => void,
): number {
  switch (block.kind) {
    case 'stats':
      return stats(doc, block.stats, y);
    case 'table':
      return drawTable(doc, autoTable, block.table, y, FRAME, continued, PORTRAIT_TABLE);
    case 'bars':
      return bars(doc, block.bars, heading(doc, block.heading, block.caption, y));
    case 'notes':
      return notes(doc, block.notes, y + 2, 1, FRAME) + 4;
    case 'text':
      return paragraphs(
        doc,
        block.paragraphs,
        block.heading ? heading(doc, block.heading, undefined, y) : y,
      );
    case 'points':
      return points(
        doc,
        block.points,
        block.heading ? heading(doc, block.heading, undefined, y) : y,
      );
  }
}

function drawSection(
  doc: Doc,
  autoTable: AutoTable,
  r: Report,
  page: ReportPage,
  n: number,
  titles: string[],
) {
  doc.addPage();
  titles[doc.getNumberOfPages() - 1] = page.title;
  runningHead(doc, r);
  let y = sectionTitle(doc, `Section ${n}`, page.title, page.lead);
  const continued = () => {
    titles[doc.getNumberOfPages() - 1] = page.title;
    runningHead(doc, r);
  };
  for (const [i, block] of page.blocks.entries()) {
    const height = heightOf(doc, block);
    // The notes under a short table go where it goes: no page holds two lines of them alone.
    const next = page.blocks[i + 1];
    const keepsNotes = block.kind === 'table' && height < LONG_TABLE && next?.kind === 'notes';
    if (y + height + (keepsNotes ? heightOf(doc, next) : 0) > FOOT - 4) {
      doc.addPage();
      continued();
      y = TOP;
    }
    y = drawBlock(doc, autoTable, block, y, continued);
  }
}

// ── Pages 1 and 2 ───────────────────────────────────────────────────────────

function coverPage(doc: jsPDF, r: Report, contents: Array<[string, number]>) {
  const logoH = 13;
  doc.addImage(LOGO, 'PNG', LEFT, 18, logoH * LOGO_RATIO, logoH);
  setText(doc, 7.5, MUTED, 'bold');
  doc.text('PRIVATE AND CONFIDENTIAL', RIGHT, 26, { align: 'right' });

  setText(doc, 8, ACCENT, 'bold');
  doc.text('FINANCIAL PLAN REPORT', LEFT, 62);
  setText(doc, 32, INK, 'normal', 'times');
  doc.text(pdfLetters(r.clientName), LEFT, 76);
  setText(doc, 12, BODY);
  doc.text(pdfLetters(`Where your plan stands today, ${r.day}.`), LEFT, 85);

  // Who and when.
  const facts: Array<[string, string, string]> = [
    ['Generated', r.asAt, 'When you downloaded it'],
    ['Your adviser', r.adviser ?? 'Not yet assigned', 'Navigate Wealth'],
    [
      'Last review',
      r.lastReviewed ?? 'Not yet',
      r.lastReviewed ? 'Newest published needs analysis' : 'No needs analysis published',
    ],
  ];
  const fy = 98;
  const fw = WIDTH / facts.length;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.5);
  doc.line(LEFT, fy, RIGHT, fy);
  facts.forEach(([label, value, sub], i) => {
    const x = LEFT + i * fw;
    setText(doc, 6.5, MUTED, 'bold');
    doc.text(label.toUpperCase(), x, fy + 6);
    setText(doc, 10.5, INK, 'bold');
    doc.text(doc.splitTextToSize(pdfLetters(value), fw - 4)[0] ?? '', x, fy + 12);
    setText(doc, 8, MUTED);
    doc.text(pdfLetters(sub), x, fy + 16.5);
  });
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.25);
  doc.line(LEFT, fy + 21, RIGHT, fy + 21);

  // Contents.
  setText(doc, 13, INK, 'normal', 'times');
  doc.text('In this report', LEFT, 134);
  let y = 141;
  for (const [title, page] of contents) {
    setText(doc, 10, BODY);
    doc.text(pdfLetters(title), LEFT, y);
    setText(doc, 10, INK, 'bold');
    doc.text(String(page), RIGHT, y, { align: 'right' });
    doc.setDrawColor(...HAIRLINE);
    doc.line(LEFT, y + 2.6, RIGHT, y + 2.6);
    y += 8;
  }

  // The headline figures.
  const bandH = 26;
  const bandY = FOOT - 12 - bandH;
  doc.setFillColor(...INK);
  doc.roundedRect(LEFT, bandY, WIDTH, bandH, 2, 2, 'F');
  const cw = WIDTH / r.cover.length;
  r.cover.forEach((s, i) => {
    const x = LEFT + i * cw;
    if (i > 0) {
      doc.setDrawColor(...BODY);
      doc.setLineWidth(0.25);
      doc.line(x, bandY + 4, x, bandY + bandH - 4);
    }
    setText(doc, 6.5, ON_INK, 'bold');
    doc.text(pdfLetters(s.label).toUpperCase(), x + 4.5, bandY + 7.5);
    setText(doc, 13, [255, 255, 255]);
    doc.text(doc.splitTextToSize(pdfLetters(s.value), cw - 8)[0] ?? '', x + 4.5, bandY + 14.5);
    if (s.sub) {
      setText(doc, 7, ON_INK);
      doc.text(doc.splitTextToSize(pdfLetters(s.sub), cw - 8).slice(0, 2), x + 4.5, bandY + 19.5);
    }
  });
}

function glancePage(doc: Doc, autoTable: AutoTable, r: Report, pageOf: (title: string) => number) {
  runningHead(doc, r);
  let y = sectionTitle(
    doc,
    'Summary',
    'Your plan at a glance',
    'Where your plan stands, in a few lines, and each plan area against what your adviser measured it on.',
  );
  y = points(doc, r.glance.points, y);

  // About this report, in a light panel.
  setText(doc, 9, BODY);
  const about = r.glance.about.map((a) => doc.splitTextToSize(pdfLetters(a), WIDTH - 10));
  const boxH = 10 + about.reduce((h, l) => h + l.length * 4.1 + 1.5, 0);
  doc.setFillColor(...PAPER);
  doc.roundedRect(LEFT, y, WIDTH, boxH, 1.5, 1.5, 'F');
  setText(doc, 6.5, MUTED, 'bold');
  doc.text('ABOUT THIS REPORT', LEFT + 5, y + 6);
  setText(doc, 9, BODY);
  let ay = y + 11;
  for (const lines of about) {
    doc.text(lines, LEFT + 5, ay);
    ay += lines.length * 4.1 + 1.5;
  }
  y += boxH + 8;

  drawTable(
    doc,
    autoTable,
    {
      title: 'Your plan areas',
      caption: r.glance.caption,
      columns: [
        { label: 'Plan area', width: 0.2 },
        { label: 'Status', width: 0.15 },
        { label: 'Where you stand', width: 0.55 },
        { label: 'Page', width: 0.1, align: 'right' },
      ],
      rows: r.glance.areas.map((a) => [
        { text: a.area },
        a.status,
        { text: a.where },
        {
          text: a.section ? String(pageOf(a.section)) : '–',
          tone: a.section ? undefined : 'muted',
        },
      ]),
      foot: [],
    },
    y,
    FRAME,
    () => runningHead(doc, r),
    PORTRAIT_TABLE,
  );
}

// ── The document ────────────────────────────────────────────────────────────

export async function buildReportPdf(r: Report): Promise<jsPDF> {
  const { JsPdf, autoTable } = await loadPdf();
  const doc: Doc = drawsAnyText(new JsPdf({ unit: 'mm', format: 'a4', orientation: 'portrait' }));
  doc.setProperties({
    title: pdfLetters(`Financial plan report, ${r.clientName}`),
    subject: pdfLetters(`Generated ${r.asAt}`),
    author: 'Navigate Wealth',
  });

  // Pages 1 and 2 wait while the sections are drawn from page 3.
  doc.addPage();
  const titles: string[] = ['Cover', 'Your plan at a glance'];
  const start = new Map<string, number>();
  r.sections.forEach((page, i) => {
    start.set(page.title, doc.getNumberOfPages() + 1);
    drawSection(doc, autoTable, r, page, i + 1, titles);
  });
  const pageOf = (title: string) => start.get(title) ?? 2;

  const pages = doc.getNumberOfPages();
  doc.setPage(1);
  coverPage(doc, r, [
    ['Your plan at a glance', 2],
    ...r.sections.map((s): [string, number] => [s.title, pageOf(s.title)]),
  ]);
  doc.setPage(2);
  glancePage(doc, autoTable, r, pageOf);
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    foot(doc, r, titles[page - 1] ?? r.sections[r.sections.length - 1].title, page, pages);
  }
  return doc;
}
