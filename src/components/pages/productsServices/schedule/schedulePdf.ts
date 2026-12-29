/**
 * Draws the portfolio schedule (`scheduleModel.ts`) as a landscape A4 PDF:
 * a summary page, then one page per kind of product, each table on its own.
 *
 * jsPDF and AutoTable load only when the client asks for the file. The
 * summary is drawn last, on the first page, so it can name the page each
 * area's tables actually start on after any table has run over.
 */
import type { jsPDF } from 'jspdf';
import {
  BODY,
  FSP_LINE,
  INK,
  LANDSCAPE_TABLE,
  LOGO,
  LOGO_RATIO,
  MUTED,
  ON_INK,
  RULE,
  TONE,
  drawTable,
  loadPdf,
  notes,
  setText,
  type Doc,
  type Frame,
} from '@/utils/pdf/brandPdf';
import { drawsAnyText, pdfLetters } from '@/shared/formatting/pdfLetters';
import type { Card, Schedule } from './scheduleModel';

const W = 297;
const H = 210;
const LEFT = 14;
const RIGHT = W - 14;
const WIDTH = RIGHT - LEFT;
const FOOT = H - 13;
const FRAME: Frame = { pageW: W, pageH: H, left: LEFT, right: RIGHT, top: 37, foot: FOOT };

// ── Running head and foot ───────────────────────────────────────────────────

function sectionHead(doc: jsPDF, title: string, s: Schedule) {
  setText(doc, 20, INK, 'normal', 'times');
  doc.text(pdfLetters(title), LEFT, 21);
  setText(doc, 9, MUTED);
  doc.text(pdfLetters(`${s.clientName}  ·  As at ${s.asAt}`), LEFT, 27);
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
  doc.text(pdfLetters(`${FSP_LINE} Prepared for ${s.clientName} only.`), LEFT, FOOT + 4.5);
  doc.text(
    pdfLetters(`Portfolio schedule · ${title} · Page ${page} of ${pages}`),
    RIGHT,
    FOOT + 4.5,
    {
      align: 'right',
    },
  );
}

// ── Summary ─────────────────────────────────────────────────────────────────

function card(doc: jsPDF, c: Card, page: number, x: number, y: number, w: number, h: number) {
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, 2, 2, 'S');
  const pad = 5;
  setText(doc, 15, INK, 'normal', 'times');
  doc.text(pdfLetters(c.title), x + pad, y + 9);
  setText(doc, 8, MUTED);
  doc.text(`Page ${page}`, x + w - pad, y + 9, { align: 'right' });
  let rowY = y + 14;
  for (const [label, value] of c.facts) {
    doc.setDrawColor(236, 231, 222);
    doc.line(x + pad, rowY, x + w - pad, rowY);
    setText(doc, 8.5, BODY);
    doc.text(pdfLetters(label), x + pad, rowY + 4.6);
    setText(doc, 8.5, INK, 'bold');
    const fitted = doc.splitTextToSize(pdfLetters(value), w - pad * 2 - 24)[0] ?? '';
    doc.text(fitted, x + w - pad, rowY + 4.6, { align: 'right' });
    rowY += 7;
  }
  doc.setDrawColor(236, 231, 222);
  doc.line(x + pad, rowY, x + w - pad, rowY);
  const tone = c.verdict.tone ?? 'muted';
  setText(doc, 8.5, TONE[tone], tone === 'muted' ? 'normal' : 'bold');
  doc.text(pdfLetters(c.verdict.text), x + pad, rowY + 5);
  if (c.verdict.sub) {
    setText(doc, 8, BODY);
    const lines = doc.splitTextToSize(pdfLetters(c.verdict.sub), w - pad * 2).slice(0, 3);
    doc.text(lines, x + pad, rowY + 9.2);
  }
}

function summary(doc: jsPDF, s: Schedule, pageOf: (section: number) => number, pages: number) {
  const logoH = 12;
  doc.addImage(LOGO, 'PNG', LEFT, 13, logoH * LOGO_RATIO, logoH);
  setText(doc, 20, INK, 'normal', 'times');
  doc.text('Portfolio schedule', RIGHT, 19.5, { align: 'right' });
  setText(doc, 10, INK);
  doc.text(pdfLetters(`As at ${s.asAt}`), RIGHT, 25.5, { align: 'right' });
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.6);
  doc.line(LEFT, 31, RIGHT, 31);

  setText(doc, 28, INK, 'normal', 'times');
  doc.text(pdfLetters(s.clientName), LEFT, 45);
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
    doc.text(pdfLetters(label).toUpperCase(), x + 5, bandY + 7);
    setText(doc, 14, [255, 255, 255]);
    doc.text(pdfLetters(value), x + 5, bandY + 14.5);
  });

  const cardsY = 84;
  const gap = 5;
  const n = Math.max(s.cards.length, 1);
  const cardW = (WIDTH - gap * (n - 1)) / n;
  const cardH = 66;
  s.cards.forEach((c, i) =>
    card(doc, c, pageOf(c.section), LEFT + i * (cardW + gap), cardsY, cardW, cardH),
  );

  notes(doc, s.notes, (s.cards.length ? cardsY + cardH : cardsY) + 9, 1, FRAME);
}

// ── The document ────────────────────────────────────────────────────────────

export async function buildSchedulePdf(s: Schedule): Promise<jsPDF> {
  const { JsPdf, autoTable } = await loadPdf();
  const doc: Doc = drawsAnyText(new JsPdf({ unit: 'mm', format: 'a4', orientation: 'landscape' }));
  doc.setProperties({
    title: pdfLetters(`Portfolio schedule, ${s.clientName}`),
    subject: pdfLetters(`As at ${s.asAt}`),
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
      y = drawTable(doc, autoTable, table, y, FRAME, continued, LANDSCAPE_TABLE);
    }
    const needed = section.notes.length > 0 ? 14 : 0;
    if (y + needed > FOOT - 3) {
      doc.addPage();
      continued();
      y = 41;
    }
    notes(doc, section.notes, y + 1, Math.min(section.notes.length, 3), FRAME);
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
