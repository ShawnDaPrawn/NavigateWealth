/**
 * The risk report as a real PDF: selectable text, A4, the same content as the
 * pages on screen (both render `buildReportModel`).
 *
 * jsPDF and its table plugin are loaded only when someone downloads a report,
 * so they stay out of the main bundle.
 */
import type { jsPDF } from 'jspdf';
import type { CellHookData, UserOptions } from 'jspdf-autotable';
import type { RiskReport, RmcpFramework } from '../../../../../../shared/compliance';
import type { Person } from '../../subjects';
import {
  BAND_COLOUR,
  TONE_COLOUR,
  buildReportModel,
  reportFileName,
  type CheckTone,
  type Pair,
  type ReportModel,
  type ReportModelOptions,
} from './reportModel';
import { BRAND_LOGO } from '@/shared/brand/brandLogo';

export interface ReportPdfOptions extends ReportModelOptions {
  /** The logo as a PNG data URL. Without it the header carries the name in type. */
  logo?: string;
}

// A4 in millimetres, with the same margins on every page.
export const PAGE_W = 210;
export const PAGE_H = 297;
export const LEFT = 18;
export const RIGHT = 18;
export const WIDTH = PAGE_W - LEFT - RIGHT;
/** First line of content, under the running header. */
export const TOP = 32;
/** Content never goes below this; the footer sits under it. */
export const BOTTOM = 272;
/** Width ÷ height of the horizontal logo. */
export const LOGO_ASPECT = BRAND_LOGO.aspect;

export const INK = '#0D1626';
export const TEXT = '#2F3747';
export const MUTED = '#5E6676';
export const LINE = '#E2DDD3';
export const PAPER = '#F6F4EF';
export const VIOLET = '#6D28D9';

const REPLACEMENTS: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '–': '-',
  '—': '-',
  '•': '*',
  '…': '...',
  ' ': ' ',
  ' ': ' ',
};

/** Tab, line feed, printable ASCII and the printable half of Latin-1. */
const drawable = (code: number) =>
  code === 9 || code === 10 || (code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff);

/** The built-in PDF fonts only cover Latin-1: swap what they cannot draw. */
export function pdfSafe(value: string): string {
  let out = '';
  for (const char of value) {
    const swapped = REPLACEMENTS[char] ?? char;
    for (const c of swapped) if (drawable(c.codePointAt(0) ?? 0)) out += c;
  }
  return out;
}

export type Doc = jsPDF & { lastAutoTable?: { finalY: number } };
export type AutoTable = (doc: jsPDF, options: UserOptions) => void;

/** Build the PDF. Call `.save(reportFileName(...))` or `.output(...)` on the result. */
export async function buildReportPdf(
  report: RiskReport,
  framework: RmcpFramework,
  person: Person | null | undefined,
  options: ReportPdfOptions = {},
): Promise<jsPDF> {
  const [{ jsPDF: JsPdf }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const model = buildReportModel(report, framework, person, options);
  const doc: Doc = new JsPdf({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  doc.setProperties({
    title: `${model.eyebrow} ${report.number}`,
    subject: model.name,
    author: 'Navigate Wealth',
  });
  const writer = new Writer(doc, autoTable as AutoTable);

  summaryPage(writer, model);
  writer.newPart();
  assessmentPage(writer, model);
  writer.newPart();
  screeningPage(writer, model);
  writer.newPart();
  signOffPage(writer, model);

  runningHeadAndFoot(doc, model, options.logo);
  return doc;
}

export { reportFileName };

// ── Layout primitives ───────────────────────────────────────────────────────

export class Writer {
  y = TOP;
  constructor(
    readonly doc: Doc,
    private readonly autoTable: AutoTable,
  ) {}

  newPage() {
    this.doc.addPage();
    this.y = TOP;
  }

  /**
   * Each part starts on a new page, unless the page before it has barely been
   * started: then it follows on, so a part's overflow never strands a nearly
   * empty sheet.
   */
  newPart() {
    if (this.y < TOP + (BOTTOM - TOP) * 0.4) {
      this.y += 4;
      this.doc.setDrawColor(INK);
      this.doc.setLineWidth(0.3);
      this.doc.line(LEFT, this.y, LEFT + WIDTH, this.y);
      this.y += 10;
    } else {
      this.newPage();
    }
  }

  /** Start a new page unless `height` more millimetres fit on this one. */
  ensure(height: number) {
    if (this.y + height > BOTTOM) this.newPage();
  }

  font(size: number, style: 'normal' | 'bold' = 'normal', colour = TEXT, family = 'helvetica') {
    this.doc.setFont(family, style);
    this.doc.setFontSize(size);
    this.doc.setTextColor(colour);
  }

  lines(text: string, width: number): string[] {
    return this.doc.splitTextToSize(pdfSafe(text), width) as string[];
  }

  /** Wrapped text that breaks across pages line by line. */
  paragraph(text: string, opts: { size?: number; colour?: string; gap?: number } = {}) {
    const size = opts.size ?? 9.5;
    const leading = size * 0.5;
    this.font(size, 'normal', opts.colour ?? TEXT);
    for (const line of this.lines(text, WIDTH)) {
      this.ensure(leading);
      this.doc.text(line, LEFT, this.y + leading * 0.75);
      this.y += leading;
    }
    this.y += opts.gap ?? 4;
  }

  /** The part title at the top of a page. */
  title(eyebrow: string, title: string, sub: string, size = 18) {
    this.font(7.5, 'bold', VIOLET);
    this.doc.text(pdfSafe(eyebrow.toUpperCase()), LEFT, this.y, { charSpace: 0.4 });
    this.y += 3;
    this.font(size, 'normal', INK, 'times');
    for (const line of this.lines(title, WIDTH)) {
      this.y += size * 0.4;
      this.doc.text(line, LEFT, this.y);
    }
    this.y += 5;
    this.font(9, 'normal', MUTED);
    for (const line of this.lines(sub, WIDTH)) {
      this.doc.text(line, LEFT, this.y);
      this.y += 4.2;
    }
    this.y += 4;
  }

  /**
   * A section heading. It only starts where `following` millimetres of content
   * fit under it, so a heading is never left alone at the foot of a page.
   */
  heading(text: string, following = 22) {
    this.ensure(10 + following);
    this.font(12, 'normal', INK, 'times');
    this.doc.text(pdfSafe(text), LEFT, this.y + 4);
    this.doc.setDrawColor(LINE);
    this.doc.setLineWidth(0.2);
    this.doc.line(LEFT, this.y + 6.2, LEFT + WIDTH, this.y + 6.2);
    this.y += 10;
  }

  /** A shaded note. Kept in one piece. */
  note(text: string) {
    this.font(9, 'normal', TEXT);
    const lines = this.lines(text, WIDTH - 8);
    const height = lines.length * 4.4 + 6;
    this.ensure(height);
    this.doc.setFillColor(PAPER);
    this.doc.roundedRect(LEFT, this.y, WIDTH, height, 1, 1, 'F');
    this.doc.text(lines, LEFT + 4, this.y + 6.2, { lineHeightFactor: 1.38 });
    this.y += height + 5;
  }

  /** A table whose rows are never split and whose heading repeats on each page. */
  table(
    head: string[] | null,
    body: string[][],
    columnStyles: UserOptions['columnStyles'],
    extra: Partial<UserOptions> = {},
  ) {
    this.autoTable(this.doc, {
      startY: this.y,
      head: head ? [head.map(pdfSafe)] : undefined,
      body: body.map((row) => row.map(pdfSafe)),
      theme: 'plain',
      margin: { top: TOP, bottom: PAGE_H - BOTTOM, left: LEFT, right: RIGHT },
      tableWidth: WIDTH,
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      styles: {
        font: 'helvetica',
        fontSize: 8.5,
        textColor: TEXT,
        cellPadding: { top: 1.8, bottom: 1.8, left: 2.5, right: 2.5 },
        lineColor: LINE,
        lineWidth: { bottom: 0.15 },
        overflow: 'linebreak',
        valign: 'top',
      },
      headStyles: {
        fillColor: PAPER,
        textColor: MUTED,
        fontStyle: 'bold',
        fontSize: 7,
      },
      columnStyles,
      ...extra,
    });
    this.y = (this.doc.lastAutoTable?.finalY ?? this.y) + 5;
  }

  /** Label and value pairs in two columns of pairs. */
  pairs(items: Pair[]) {
    const body: string[][] = [];
    for (let i = 0; i < items.length; i += 2) {
      const a = items[i];
      const b = items[i + 1];
      body.push([a.label, a.value, b?.label ?? '', b?.value ?? '']);
    }
    const label = { cellWidth: 34, textColor: MUTED, fontSize: 7.5 };
    const value = { cellWidth: WIDTH / 2 - 34, textColor: INK, fontStyle: 'bold' as const };
    this.table(null, body, { 0: label, 1: value, 2: label, 3: value });
  }
}

/** Colour one column's text by the row's tone. */
const toneColumn =
  (column: number, tones: CheckTone[]) =>
  (data: CellHookData): void => {
    if (data.section !== 'body' || data.column.index !== column) return;
    const tone = tones[data.row.index];
    if (!tone) return;
    data.cell.styles.textColor = TONE_COLOUR[tone];
    data.cell.styles.fontStyle = 'bold';
  };

// ── Part 1: summary ─────────────────────────────────────────────────────────

function summaryPage(w: Writer, m: ReportModel) {
  const { doc } = w;
  w.title(m.eyebrow, m.name, m.subtitle, 22);

  // Score panel beside the summary and the scale.
  const panelW = 52;
  const sumX = LEFT + panelW + 6;
  const sumW = WIDTH - panelW - 10;
  w.font(9.5, 'normal', TEXT);
  const summary = w.lines(m.summary, sumW);
  const height = Math.max(40, summary.length * 4.6 + 24);
  const top = w.y;
  doc.setDrawColor(INK);
  doc.setLineWidth(0.3);
  doc.setFillColor(INK);
  doc.rect(LEFT, top, panelW, height, 'F');
  doc.rect(LEFT, top, WIDTH, height, 'S');
  w.font(7, 'bold', '#C5CAD3');
  doc.text(m.staff ? 'SCREENING SCORE' : 'RISK SCORE', LEFT + 6, top + 8, { charSpace: 0.4 });
  w.font(34, 'normal', '#FFFFFF', 'times');
  doc.text(String(m.score), LEFT + 6, top + 23);
  const scoreW = doc.getTextWidth(String(m.score));
  w.font(10, 'normal', '#9AA3B2');
  doc.text('/ 100', LEFT + 8 + scoreW, top + 23);
  w.font(8, 'bold', BAND_COLOUR[m.band]);
  const label = pdfSafe(m.bandLabel.toUpperCase());
  doc.setFillColor('#FFFFFF');
  doc.roundedRect(LEFT + 6, top + 28, doc.getTextWidth(label) + 6, 6.5, 0.8, 0.8, 'F');
  doc.text(label, LEFT + 9, top + 32.5);

  w.font(9.5, 'normal', TEXT);
  doc.text(summary, sumX, top + 8, { lineHeightFactor: 1.4 });
  scale(w, m, sumX, top + height - 12, sumW);
  w.y = top + height + 6;

  // Decision, due diligence, next review.
  const colW = WIDTH / 3;
  const cells = m.outcome.map((o) => {
    w.font(8, 'normal', MUTED);
    const lines = w.lines(o.detail, colW - 8);
    w.font(10, 'bold', INK);
    return { ...o, lines, valueLines: w.lines(o.value, colW - 8).slice(0, 2) };
  });
  const valueH = Math.max(...cells.map((c) => c.valueLines.length)) * 4.4;
  const boxH = 10.5 + valueH + Math.max(...cells.map((c) => c.lines.length)) * 3.8;
  doc.setDrawColor(LINE);
  doc.setLineWidth(0.2);
  doc.roundedRect(LEFT, w.y, WIDTH, boxH, 1, 1, 'S');
  cells.forEach((cell, i) => {
    const x = LEFT + i * colW;
    if (i > 0) doc.line(x, w.y, x, w.y + boxH);
    w.font(6.8, 'bold', MUTED);
    doc.text(pdfSafe(cell.label.toUpperCase()), x + 4, w.y + 5.5, { charSpace: 0.3 });
    w.font(10, 'bold', INK);
    doc.text(cell.valueLines, x + 4, w.y + 10.5, { lineHeightFactor: 1.25 });
    w.font(8, 'normal', MUTED);
    doc.text(cell.lines, x + 4, w.y + 10.5 + valueH, { lineHeightFactor: 1.35 });
  });
  w.y += boxH + 6;

  // Checks at a glance.
  w.heading('Checks at a glance', 16);
  const perRow = Math.min(m.tiles.length, m.tiles.length > 5 ? 4 : 5) || 1;
  const tileW = (WIDTH - (perRow - 1) * 3) / perRow;
  m.tiles.forEach((tile, i) => {
    const col = i % perRow;
    if (col === 0 && i > 0) w.y += 14.5;
    if (col === 0) w.ensure(14.5);
    const x = LEFT + col * (tileW + 3);
    doc.setDrawColor(LINE);
    doc.roundedRect(x, w.y, tileW, 12.5, 1, 1, 'S');
    doc.setFillColor(TONE_COLOUR[tile.tone]);
    doc.circle(x + 4.5, w.y + 6.2, 1.6, 'F');
    w.font(7.2, 'normal', MUTED);
    doc.text(pdfSafe(tile.label), x + 8, w.y + 5);
    w.font(8.5, 'bold', INK);
    doc.text(w.lines(tile.value, tileW - 9)[0] ?? '', x + 8, w.y + 9.6);
  });
  w.y += 17;

  w.heading('What drives the score', 12);
  if (m.drivers.length) {
    w.table(
      null,
      m.drivers.map((d) => [`+${d.points}`, `${d.question}\n${d.answer}`]),
      {
        0: { cellWidth: 14, fontStyle: 'bold', textColor: INK, fontSize: 11, font: 'times' },
        1: { cellWidth: WIDTH - 14 },
      },
    );
  } else {
    w.paragraph('Every answer was in the lowest-risk range.');
  }

  w.heading('How the score is made up', m.factors.length * 6);
  for (const factor of m.factors) {
    w.ensure(6);
    const share = factor.weight ? factor.score / factor.weight : 0;
    w.font(8.5, 'normal', TEXT);
    doc.text(w.lines(factor.name, 58)[0] ?? '', LEFT, w.y + 3);
    doc.setFillColor('#EFEBE3');
    doc.rect(LEFT + 60, w.y + 0.6, WIDTH - 84, 2.8, 'F');
    doc.setFillColor(share > 0.6 ? BAND_COLOUR.high : share > 0.35 ? BAND_COLOUR.medium : INK);
    if (share > 0) doc.rect(LEFT + 60, w.y + 0.6, (WIDTH - 84) * Math.min(1, share), 2.8, 'F');
    w.font(8.5, 'bold', INK);
    doc.text(`${factor.score.toFixed(1)} / ${factor.weight}`, LEFT + WIDTH, w.y + 3, {
      align: 'right',
    });
    w.y += 6;
  }
  w.y += 2;

  if (m.report.note) {
    w.heading('Assessor’s note', 14);
    w.note(m.report.note);
  }
}

/** The Low / Medium / High bar with a marker at the score. */
function scale(w: Writer, m: ReportModel, x: number, y: number, width: number) {
  const { doc } = w;
  const segments: Array<[number, number, string]> = [
    [0, m.mediumFrom, BAND_COLOUR.low],
    [m.mediumFrom, m.highFrom, BAND_COLOUR.medium],
    [m.highFrom, 100, BAND_COLOUR.high],
  ];
  for (const [from, to, colour] of segments) {
    doc.setFillColor(colour);
    doc.rect(x + (from / 100) * width, y, ((to - from) / 100) * width - 0.5, 2.6, 'F');
  }
  const at = x + (Math.max(0, Math.min(100, m.score)) / 100) * width;
  doc.setFillColor('#FFFFFF');
  doc.rect(at - 0.9, y - 1.4, 1.8, 5.4, 'F');
  doc.setFillColor(INK);
  doc.rect(at - 0.4, y - 1.4, 0.8, 5.4, 'F');
  w.font(6.8, 'normal', MUTED);
  doc.text('0 Low', x, y + 6.5);
  doc.text(`${m.mediumFrom} Medium`, x + (m.mediumFrom / 100) * width, y + 6.5);
  doc.text(`${m.highFrom} High`, x + (m.highFrom / 100) * width, y + 6.5);
  doc.text('100', x + width, y + 6.5, { align: 'right' });
}

// ── Part 2: the questions ───────────────────────────────────────────────────

function assessmentPage(w: Writer, m: ReportModel) {
  const { doc } = w;
  w.title(
    'Part 2',
    m.staff ? 'Screening questions' : 'Risk assessment',
    'Every question, the answer given, and its points. Factor totals are scaled by their weight.',
  );
  for (const factor of m.factors) {
    w.table(
      null,
      factor.questions.map((q) => [
        String(q.number),
        `${q.text}\n${q.answer}${q.alwaysHigh ? '  (always High)' : ''}`,
        `${q.points} / ${q.max}`,
      ]),
      {
        0: { cellWidth: 9, textColor: MUTED },
        1: { cellWidth: WIDTH - 9 - 42 },
        2: { cellWidth: 42, halign: 'right', fontStyle: 'bold', textColor: INK },
      },
      {
        head: [
          [
            { content: pdfSafe(factor.name), colSpan: 2 },
            {
              content: `Weight ${factor.weight}%   ${factor.score.toFixed(1)} of ${factor.weight}`,
              styles: { halign: 'right' },
            },
          ],
        ],
        // A whole factor moves to the next page rather than splitting.
        pageBreak: 'avoid',
        headStyles: { fillColor: PAPER, textColor: INK, fontStyle: 'bold', fontSize: 8.5 },
        didParseCell: (data) => {
          if (data.section !== 'body' || data.column.index !== 2) return;
          const q = factor.questions[data.row.index];
          const share = q && q.max ? q.points / q.max : 0;
          data.cell.styles.textColor =
            share > 0.6 ? BAND_COLOUR.high : share > 0.3 ? BAND_COLOUR.medium : INK;
        },
      },
    );
    w.y -= 2;
  }
  w.y += 2;

  // Totals, kept in one piece.
  w.ensure(18);
  const cells: Array<[string, string]> = [
    ['Score', m.totals.score],
    ['Rating from the score', m.totals.fromScore],
    ['Overrides', m.totals.overrides],
    ['Final rating', m.totals.final],
  ];
  const colW = WIDTH / cells.length;
  doc.setFillColor(INK);
  doc.roundedRect(LEFT, w.y, WIDTH, 16, 1, 1, 'F');
  cells.forEach(([label, value], i) => {
    const x = LEFT + i * colW + 4;
    w.font(6.8, 'bold', '#C5CAD3');
    doc.text(pdfSafe(label.toUpperCase()), x, w.y + 6, { charSpace: 0.3 });
    w.font(9.5, 'bold', '#FFFFFF');
    doc.text(w.lines(value, colW - 6)[0] ?? '', x, w.y + 11.5);
  });
  w.y += 22;
}

// ── Part 3: verification and screening ──────────────────────────────────────

function screeningPage(w: Writer, m: ReportModel) {
  w.title(
    'Part 3',
    'Verification and screening',
    'What was checked, against what, and what came back.',
  );

  w.heading(m.identityTitle);
  w.pairs(m.identity);
  w.paragraph(m.identityNote, { size: 8, colour: MUTED, gap: 5 });

  if (m.ownership) {
    const o = m.ownership;
    w.heading('Ownership and control');
    w.paragraph(`Beneficial owners: ${o.basis}.`, { size: 9, gap: 3 });
    if (o.rows.length) {
      w.table(
        ['PERSON', 'ROLE', 'HOLDS', 'BENEFICIAL OWNER', 'IDENTITY', 'SCREENING'],
        o.rows.map((r) => [
          r.name + (r.exposure ? ` · ${r.exposure}` : ''),
          r.roles,
          r.holding || '-',
          r.beneficialOwner || 'No',
          r.identity,
          r.screening,
        ]),
        {
          0: { cellWidth: 40 },
          1: { cellWidth: 28 },
          2: { cellWidth: 18 },
          3: { cellWidth: 30 },
          4: { cellWidth: WIDTH - 142 },
          5: { cellWidth: 26 },
        },
        {
          didParseCell: (data: CellHookData) => {
            toneColumn(
              4,
              o.rows.map((r) => r.identityTone),
            )(data);
            toneColumn(
              5,
              o.rows.map((r) => r.screeningTone),
            )(data);
          },
        },
      );
    } else {
      w.paragraph('Nobody is recorded behind this entity.');
    }
    for (const gap of o.gaps) w.paragraph(`Gap: ${gap}`, { size: 8.5, gap: 1.5 });
    w.paragraph(o.note, { size: 8, colour: MUTED, gap: 5 });
  }

  w.heading('Lists screened');
  if (m.lists.length) {
    w.table(
      ['LIST', 'TYPE', 'VERSION', 'ENTRIES', 'RESULT'],
      m.lists.map((l) => [l.name, l.type, l.version, l.entries, l.result]),
      {
        0: { cellWidth: 58 },
        1: { cellWidth: 36 },
        2: { cellWidth: 24 },
        3: { cellWidth: 18, halign: 'right' },
        4: { cellWidth: WIDTH - 136 },
      },
      {
        didParseCell: toneColumn(
          4,
          m.lists.map((l) => l.tone),
        ),
      },
    );
  }
  w.paragraph(m.screeningNote, { size: 8.5, colour: MUTED, gap: 5 });

  if (m.decisions.length) {
    w.heading('Decisions on possible matches');
    w.table(
      ['LIST ENTRY', 'LIST', 'MATCH', 'DECISION', 'REASON', 'DECIDED BY'],
      m.decisions.map((d) => [d.entry, d.list, d.similarity, d.decision, d.reason, d.by]),
      {
        0: { cellWidth: 32 },
        1: { cellWidth: 28 },
        2: { cellWidth: 14 },
        3: { cellWidth: 32 },
        4: { cellWidth: WIDTH - 134 },
        5: { cellWidth: 28 },
      },
      {
        didParseCell: toneColumn(
          3,
          m.decisions.map((d) => d.tone),
        ),
      },
    );
  }

  if (m.media) {
    w.heading('Adverse media');
    if (m.media.findings.length) {
      w.table(
        ['SOURCE', 'WHAT IT SAYS', 'AI VIEW', 'DECISION'],
        m.media.findings.map((f) => [f.source, f.what, f.aiView, f.decision]),
        {
          0: { cellWidth: 34 },
          1: { cellWidth: WIDTH - 102 },
          2: { cellWidth: 28 },
          3: { cellWidth: 40 },
        },
      );
    }
    w.paragraph(`${m.media.status}. ${m.media.note}`, { size: 8.5, gap: 5 });
  }

  if (m.staff) {
    w.heading('Competence and integrity');
    if (m.competence.length) {
      w.table(
        ['CHECK', 'BASIS', 'RESULT'],
        m.competence.map((c) => [c.check, c.basis, c.result]),
        { 0: { cellWidth: 70 }, 1: { cellWidth: 44 }, 2: { cellWidth: WIDTH - 114 } },
        {
          didParseCell: toneColumn(
            2,
            m.competence.map((c) => c.tone),
          ),
        },
      );
    } else {
      w.paragraph('No further checks are required for this rating.');
    }
  } else {
    w.heading('Purpose of the relationship and source of funds');
    w.pairs(m.relationship);
  }
}

// ── Part 4: requirements and sign-off ───────────────────────────────────────

function signOffPage(w: Writer, m: ReportModel) {
  const { doc } = w;
  w.title(
    'Part 4',
    'Requirements and sign-off',
    `What a ${m.bandLabel.toLowerCase().replace(' risk', '')} rating requires, and whether it is on file. ${m.requirementsMet.done} of ${m.requirementsMet.required} required items are met.`,
  );
  w.table(
    ['STATUS', 'REQUIREMENT', 'BASIS', 'EVIDENCE'],
    m.requirements.map((r) => [
      r.status === 'done' ? 'Done' : r.status === 'waiting' ? 'Waiting' : 'To do',
      r.name + (r.need === 'optional' ? ' (optional)' : ''),
      r.basis,
      r.evidenceText + (r.documentsText ? `\nDocuments: ${r.documentsText}` : ''),
    ]),
    {
      0: { cellWidth: 17 },
      1: { cellWidth: 62 },
      2: { cellWidth: 34 },
      3: { cellWidth: WIDTH - 113 },
    },
    {
      didParseCell: toneColumn(
        0,
        m.requirements.map((r) => r.tone),
      ),
    },
  );

  w.paragraph(m.requirementsNote, { size: 8, colour: MUTED });

  w.heading('Declaration', 46);
  w.paragraph(m.declaration, { gap: 10 });
  const colW = (WIDTH - 10) / 2;
  const notes = m.signatures.map((s) => {
    w.font(8, 'normal', MUTED);
    return s.note ? w.lines(`“${s.note}”`, colW) : [];
  });
  const sigH = 12 + Math.max(...notes.map((n) => n.length)) * 3.8;
  w.ensure(sigH);
  m.signatures.forEach((s, i) => {
    const x = LEFT + i * (colW + 10);
    doc.setDrawColor(INK);
    doc.setLineWidth(0.3);
    doc.line(x, w.y, x + colW, w.y);
    w.font(9.5, 'bold', INK);
    doc.text(pdfSafe(s.name), x, w.y + 5);
    w.font(8.5, 'normal', MUTED);
    doc.text(pdfSafe(s.line), x, w.y + 9.5);
    w.font(8, 'normal', MUTED);
    if (notes[i].length) doc.text(notes[i], x, w.y + 13.5, { lineHeightFactor: 1.35 });
  });
  w.y += sigH + 4;
  if (m.signOffNote) w.paragraph(m.signOffNote, { size: 9, colour: INK });

  w.heading('History');
  if (m.history.length) {
    w.table(
      ['DATE', 'WHAT HAPPENED', 'WHO'],
      m.history.map((h) => [h.at, h.what, h.by]),
      { 0: { cellWidth: 36 }, 1: { cellWidth: WIDTH - 76 }, 2: { cellWidth: 40 } },
    );
  } else {
    w.paragraph('Nothing has been recorded yet.');
  }

  w.note(`Record keeping. ${m.recordKeeping}`);
}

// ── Running header and footer ───────────────────────────────────────────────

function runningHeadAndFoot(doc: Doc, m: ReportModel, logo?: string) {
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);

    let drewLogo = false;
    if (logo) {
      try {
        doc.addImage(logo, 'PNG', LEFT, 11, 5 * LOGO_ASPECT, 5, 'nw-logo', 'FAST');
        drewLogo = true;
      } catch {
        // An unreadable image falls back to the name in type.
      }
    }
    if (!drewLogo) {
      doc.setFont('times', 'normal');
      doc.setFontSize(15);
      doc.setTextColor(INK);
      doc.text('Navigate Wealth', LEFT, 18);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(INK);
    doc.text(pdfSafe(m.report.number), PAGE_W - RIGHT, 13, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(MUTED);
    doc.text(pdfSafe(`${m.date} · RMCP version ${m.version}`), PAGE_W - RIGHT, 17, {
      align: 'right',
    });
    doc.text(pdfSafe(m.name), PAGE_W - RIGHT, 21, { align: 'right' });
    doc.setDrawColor(LINE);
    doc.setLineWidth(0.2);
    doc.line(LEFT, 26, PAGE_W - RIGHT, 26);

    doc.line(LEFT, 277, PAGE_W - RIGHT, 277);
    doc.setFontSize(6.8);
    doc.setTextColor(MUTED);
    doc.text(doc.splitTextToSize(pdfSafe(m.legalBasis), WIDTH - 62) as string[], LEFT, 281, {
      lineHeightFactor: 1.3,
    });
    doc.setFont('helvetica', 'bold');
    doc.text('Confidential', PAGE_W - RIGHT, 281, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.text(`RMCP version ${pdfSafe(m.version)}`, PAGE_W - RIGHT, 284.2, { align: 'right' });
    doc.text(`Page ${page} of ${pages}`, PAGE_W - RIGHT, 287.4, { align: 'right' });
  }
}
