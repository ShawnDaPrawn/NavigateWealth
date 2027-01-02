/**
 * Draws a Record of Advice (`src/shared/advice-records/document.ts`) as a
 * portrait A4 PDF, in the same style as the client report: the shared palette,
 * logo and tables of `src/shared/brand/pdfStyle.ts`.
 *
 * It is the only thing that draws the record, and it is given the finished
 * document and nothing else, so the same record always gives the same pages.
 * It also returns where each person signs, so that the record can be sent for
 * signature without anybody placing a field.
 *
 * @module advice-records/record-pdf
 */
import { jsPDF } from 'npm:jspdf';
import autoTableMod from 'npm:jspdf-autotable';

import type {
  AdviceDocument,
  DocumentBlock,
  DocumentSection,
} from '../../../shared/advice-records/document.ts';
import type { SignaturePlace } from '../../../shared/advice-records/signing.ts';
import { FIRM } from '../../../shared/advice-records/standing.ts';
import {
  ACCENT,
  BODY,
  FSP_LINE,
  INK,
  LOGO,
  LOGO_RATIO,
  MUTED,
  PAPER,
  PORTRAIT_TABLE,
  RULE,
  drawTable,
  setText,
  type AutoTable,
  type Doc,
  type Frame,
} from '../../../shared/brand/pdfStyle.ts';
import { drawsAnyText, pdfLetters } from '../../../shared/formatting/pdfLetters.ts';
import { drawnWidth, wrapRuns } from '../../../shared/formatting/textLayout.ts';

const autoTable = autoTableMod as unknown as AutoTable;

const W = 210;
const H = 297;
const LEFT = 18;
const RIGHT = W - 18;
const WIDTH = RIGHT - LEFT;
const FOOT = H - 14;
const TOP = 28;
const FLOOR = FOOT - 5;
const FRAME: Frame = { pageW: W, pageH: H, left: LEFT, right: RIGHT, top: TOP, foot: FOOT };

/** Body text: size, and the height of a line. */
const TEXT = { size: 9.5, line: 4.5 } as const;
/** The most lines of one text that fit on a page, with its label above them. */
const PAGE_LINES = Math.floor((FLOOR - TOP - 7) / TEXT.line);
/** A text in parts that each fit on a page; almost always a single one. */
const byPage = (lines: string[]) =>
  Array.from({ length: Math.max(1, Math.ceil(lines.length / PAGE_LINES)) }, (_, at) =>
    lines.slice(at * PAGE_LINES, (at + 1) * PAGE_LINES),
  );
/** A table that is taller than this may start low on a page and run on. */
const LONG_TABLE = 62;

export interface RecordPdf {
  bytes: Uint8Array<ArrayBuffer>;
  pages: number;
  places: SignaturePlace[];
}

class Writer {
  readonly doc: Doc;
  readonly places: SignaturePlace[] = [];
  y = TOP;

  constructor(private readonly record: AdviceDocument) {
    this.doc = drawsAnyText(new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }));
    this.doc.setProperties({
      title: `Record of Advice ${record.fullReference}, ${record.clientNames}`,
      author: FIRM.name,
      creator: FIRM.name,
    });
  }

  /** The lines of a text, measured as they are drawn (GUIDELINES §25.4). */
  private wrap(
    text: string,
    width: number,
    size: number,
    style: 'normal' | 'bold' = 'normal',
    font = 'helvetica',
  ): string[] {
    this.doc.setFont(font, style);
    this.doc.setFontSize(size);
    const measure = (run: { text: string }) =>
      drawnWidth(run.text, (sign) => this.doc.getTextWidth(sign));
    // jsPDF's own letter widths are up to half a per cent below what is drawn.
    return wrapRuns([{ text: pdfLetters(text) }], width * 0.994, measure).map((line) =>
      line.map((run) => run.text).join(''),
    );
  }

  private runningHead = () => {
    const { doc, record } = this;
    const logoH = 5.6;
    doc.addImage(LOGO, 'PNG', LEFT, 7, logoH * LOGO_RATIO, logoH);
    setText(doc, 8, MUTED);
    doc.text(`Record of Advice  ·  ${record.fullReference}`, RIGHT, 11.2, { align: 'right' });
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.5);
    doc.line(LEFT, 16.5, RIGHT, 16.5);
  };

  private turn = () => {
    this.doc.addPage();
    this.runningHead();
    this.y = TOP;
  };

  /** Starts a new page unless this much still fits on this one. */
  private room(height: number) {
    if (this.y + height > FLOOR) this.turn();
  }

  // ── The first page ────────────────────────────────────────────────────────

  private title() {
    const { doc, record } = this;
    const logoH = 11;
    doc.addImage(LOGO, 'PNG', LEFT, 15, logoH * LOGO_RATIO, logoH);
    setText(doc, 7.5, MUTED, 'bold');
    doc.text('PRIVATE AND CONFIDENTIAL', RIGHT, 22, { align: 'right' });

    setText(doc, 8, ACCENT, 'bold');
    doc.text('RECORD OF ADVICE', LEFT, 44);
    const names = this.wrap(record.clientNames, WIDTH, 26, 'normal', 'times');
    setText(doc, 26, INK, 'normal', 'times');
    doc.text(names, LEFT, 55);
    let y = 55 + (names.length - 1) * 10 + 7;
    const about = this.wrap(record.subtitle, WIDTH, 11);
    setText(doc, 11, BODY);
    doc.text(about, LEFT, y);
    y += about.length * 5 + 2;

    doc.setDrawColor(...INK);
    doc.setLineWidth(0.5);
    doc.line(LEFT, y, RIGHT, y);
    const widths = [0.24, 0.22, 0.25, 0.29];
    let x = LEFT;
    record.strip.forEach(({ label, value }, at) => {
      const width = widths[at] * WIDTH;
      setText(doc, 6.5, MUTED, 'bold');
      doc.text(label.toUpperCase(), x, y + 6);
      const shown = this.wrap(value, width - 3, 9.5, 'bold').slice(0, 2);
      setText(doc, 9.5, INK, 'bold');
      doc.text(shown, x, y + 11.5);
      x += width;
    });
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.25);
    doc.line(LEFT, y + 18.5, RIGHT, y + 18.5);
    this.y = y + 26;

    if (record.summary.length > 0) {
      this.block({ kind: 'text', heading: 'In short', paragraphs: record.summary });
    }
    this.block({
      kind: 'table',
      heading: 'What we recommend',
      columns: [
        { label: 'Advice on', width: 0.24 },
        { label: 'Recommendation', width: 0.46 },
        { label: 'Main terms', width: 0.3 },
      ],
      rows: record.glance,
    });
  }

  // ── Blocks ────────────────────────────────────────────────────────────────

  private heading(words: string) {
    setText(this.doc, 12, INK, 'normal', 'times');
    this.doc.text(words, LEFT, this.y + 4);
    this.y += 8.5;
  }

  /** Paragraphs that run over the page by line, never leaving one line alone. */
  private paragraphs(items: string[], style: { size: number; line: number } = TEXT) {
    for (const item of items) {
      const lines = this.wrap(item, WIDTH, style.size);
      this.room(Math.min(lines.length, 3) * style.line);
      for (const line of lines) {
        this.room(style.line);
        setText(this.doc, style.size, BODY);
        this.doc.text(line, LEFT, this.y + 3);
        this.y += style.line;
      }
      this.y += 2;
    }
    this.y += 3.5;
  }

  private panel(heading: string, items: string[]) {
    const { doc } = this;
    const inner = WIDTH - 12;
    const wrapped = items.map((item) => this.wrap(item, inner, 10));
    const height = 13 + wrapped.reduce((sum, lines) => sum + lines.length * 4.7 + 1.5, 0);
    // A recommendation longer than a page is drawn as plain text.
    if (height > FLOOR - TOP) {
      this.heading(heading);
      this.paragraphs(items);
      return;
    }
    this.room(height);
    doc.setFillColor(...PAPER);
    doc.roundedRect(LEFT, this.y, WIDTH, height, 1.5, 1.5, 'F');
    doc.setFillColor(...ACCENT);
    doc.rect(LEFT, this.y, 1.1, height, 'F');
    setText(doc, 7, ACCENT, 'bold');
    doc.text(heading.toUpperCase(), LEFT + 6, this.y + 6.5);
    let at = this.y + 12.5;
    for (const lines of wrapped) {
      setText(doc, 10, INK);
      doc.text(lines, LEFT + 6, at);
      at += lines.length * 4.7 + 1.5;
    }
    this.y += height + 6;
  }

  private points(items: string[]) {
    const { doc } = this;
    for (const item of items) {
      byPage(this.wrap(item, WIDTH - 5, TEXT.size)).forEach((lines, part) => {
        this.room(lines.length * TEXT.line);
        if (part === 0) {
          doc.setFillColor(...ACCENT);
          doc.circle(LEFT + 1, this.y + 1.8, 0.7, 'F');
        }
        setText(doc, TEXT.size, BODY);
        doc.text(lines, LEFT + 5, this.y + 3);
        this.y += lines.length * TEXT.line;
      });
      this.y += 1.6;
    }
    this.y += 3.5;
  }

  private tableHeight(block: Extract<DocumentBlock, { kind: 'table' }>) {
    const rows = block.rows.map((row) => {
      const lines = row.map(
        (cell, at) =>
          this.wrap(cell, block.columns[at].width * WIDTH - 4, PORTRAIT_TABLE.fontSize).length,
      );
      return 5 + Math.max(...lines) * 3.4;
    });
    return { all: 16 + rows.reduce((sum, row) => sum + row, 0), first: 16 + (rows[0] ?? 0) };
  }

  private table(block: Extract<DocumentBlock, { kind: 'table' }>) {
    const { all, first } = this.tableHeight(block);
    // A short table stays whole; a long one never leaves its head alone.
    this.room(all <= LONG_TABLE ? all : Math.max(first, LONG_TABLE / 2));
    this.y = drawTable(
      this.doc,
      autoTable,
      {
        title: block.heading,
        caption: '',
        columns: block.columns,
        rows: block.rows.map((row) => row.map((text) => ({ text }))),
        foot: [],
      },
      this.y,
      FRAME,
      this.runningHead,
      PORTRAIT_TABLE,
    );
    if (block.note) {
      this.y -= 3.5;
      const lines = this.wrap(block.note, WIDTH, 8);
      this.room(lines.length * 3.8);
      setText(this.doc, 8, MUTED);
      this.doc.text(lines, LEFT, this.y);
      this.y += lines.length * 3.8 + 4;
    }
  }

  /** A label above its value, two to a row; a long value takes the whole row. */
  private details(rows: Array<{ label: string; value: string }>, wide = false) {
    const { doc } = this;
    const gap = 8;
    const half = (WIDTH - gap) / 2;
    const labelW = WIDTH * 0.32;
    const cells = rows.flatMap(({ label, value }) => {
      const full = wide || this.wrap(value, half, TEXT.size).length > 2;
      const width = wide ? WIDTH - labelW - 4 : full ? WIDTH : half;
      const parts = byPage(this.wrap(value, width, TEXT.size));
      return parts.map((lines, at) => ({
        ...{ label: at === 0 ? label : '', full, lines },
        /** The rule is under its last part. */
        goesOn: at < parts.length - 1,
      }));
    });
    for (let at = 0; at < cells.length;) {
      const pair = cells[at].full || cells[at + 1]?.full !== false ? 1 : 2;
      const row = cells.slice(at, at + pair);
      const labels = wide ? this.wrap(row[0].label, labelW, TEXT.size, 'bold') : [];
      const tall = Math.max(labels.length, ...row.map(({ lines }) => lines.length));
      const height = tall * TEXT.line + (wide ? 3 : 6.4);
      this.room(height);
      row.forEach(({ label, lines, goesOn }, column) => {
        const x = LEFT + column * (half + gap);
        if (wide) {
          setText(doc, TEXT.size, INK, 'bold');
          doc.text(labels, LEFT, this.y + 4);
          setText(doc, TEXT.size, BODY);
          doc.text(lines, LEFT + labelW + 4, this.y + 4);
        } else {
          setText(doc, 7.5, MUTED);
          doc.text(label, x, this.y + 3);
          setText(doc, TEXT.size, INK);
          doc.text(lines, x, this.y + 7.2);
        }
        if (goesOn) return;
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.2);
        const end = wide || pair === 1 ? RIGHT : x + half;
        doc.line(x, this.y + height - 0.6, end, this.y + height - 0.6);
      });
      this.y += height + 0.6;
      at += pair;
    }
    this.y += 4.5;
  }

  private small(items: Array<{ heading: string; text: string }>) {
    const { doc } = this;
    for (const { heading, text } of items) {
      const lines = this.wrap(text, WIDTH, TEXT.size);
      this.room(5 + lines.length * TEXT.line);
      setText(doc, TEXT.size, INK, 'bold');
      doc.text(heading, LEFT, this.y + 3);
      setText(doc, TEXT.size, BODY);
      doc.text(lines, LEFT, this.y + 7.8);
      this.y += 5 + lines.length * TEXT.line + 2.8;
    }
    this.y += 2;
  }

  /** A box for the e-signature module to put something in, in per cent of the page. */
  private place(
    { role, kind, options }: Pick<SignaturePlace, 'role' | 'kind' | 'options'>,
    box: { x: number; bottom: number; width: number; height: number },
  ) {
    this.places.push({
      ...{ role, kind, page: this.doc.getNumberOfPages() },
      x: (box.x / W) * 100,
      y: ((box.bottom - box.height) / H) * 100,
      width: (box.width / W) * 100,
      height: (box.height / H) * 100,
      ...(options ? { options } : {}),
    });
  }

  private choices({ choices, open }: Extract<DocumentBlock, { kind: 'choices' }>) {
    const { doc } = this;
    if (open) {
      this.place(
        { role: 'client', kind: 'choice', options: choices.map(({ text }) => text) },
        { x: LEFT + 24, bottom: this.y - 2.5, width: WIDTH - 24, height: 6.5 },
      );
    }
    this.room(choices.length * 8);
    for (const { text, chosen } of choices) {
      doc.setDrawColor(...INK);
      doc.setLineWidth(0.35);
      doc.rect(LEFT, this.y, 4, 4, 'S');
      if (chosen) {
        doc.setLineWidth(0.6);
        doc.line(LEFT + 0.8, this.y + 2.1, LEFT + 1.7, this.y + 3.1);
        doc.line(LEFT + 1.7, this.y + 3.1, LEFT + 3.3, this.y + 0.9);
      }
      setText(doc, 10, INK, chosen ? 'bold' : 'normal');
      doc.text(text, LEFT + 7, this.y + 3.2);
      this.y += 7.5;
    }
    this.y += 3.5;
  }

  private signatures(people: Extract<DocumentBlock, { kind: 'signatures' }>['people']) {
    const { doc } = this;
    const height = 23;
    const signW = WIDTH * 0.6;
    const dateX = LEFT + WIDTH * 0.68;
    const dateW = RIGHT - dateX;
    for (const { role, name, as } of people) {
      this.room(height);
      const line = this.y + 13;
      doc.setDrawColor(...INK);
      doc.setLineWidth(0.3);
      doc.line(LEFT, line, LEFT + signW, line);
      doc.line(dateX, line, RIGHT, line);
      setText(doc, 9, INK, 'bold');
      doc.text(name || ' ', LEFT, line + 4.5);
      setText(doc, 8, MUTED);
      doc.text(as, LEFT, line + 8.3);
      doc.text('Date', dateX, line + 4.5);
      this.place({ role, kind: 'signature' }, { x: LEFT, bottom: line, width: signW, height: 12 });
      this.place({ role, kind: 'date' }, { x: dateX, bottom: line, width: dateW, height: 7 });
      this.y += height;
    }
    this.y += 4;
  }

  private block(block: DocumentBlock) {
    if (block.kind === 'table') return this.table(block);
    if (block.kind === 'panel') return this.panel(block.heading, block.paragraphs);
    if (block.kind === 'signatures') return this.signatures(block.people);
    if (block.heading) {
      // A heading stays with the first lines under it.
      this.room(8.5 + 3 * TEXT.line);
      this.heading(block.heading);
    }
    switch (block.kind) {
      case 'text':
        return this.paragraphs(block.paragraphs);
      case 'points':
        return this.points(block.points);
      case 'details':
        return this.details(block.rows, block.wide);
      case 'small':
        return this.small(block.items);
      case 'choices':
        return this.choices(block);
    }
  }

  // ── Sections ──────────────────────────────────────────────────────────────

  private section({ kicker, title, starts, blocks }: DocumentSection) {
    const { doc } = this;
    const full = this.y > (starts === 'half' ? H / 2 : FLOOR - 58);
    if (starts === 'page' || full) this.turn();
    else if (this.y > TOP) this.y += 4;
    setText(doc, 7.5, ACCENT, 'bold');
    doc.text(kicker.toUpperCase(), LEFT, this.y + 1);
    const lines = this.wrap(title, WIDTH, 19, 'normal', 'times');
    setText(doc, 19, INK, 'normal', 'times');
    doc.text(lines, LEFT, this.y + 9.5);
    this.y += 9.5 + (lines.length - 1) * 7.5 + 7;
    for (const block of blocks) this.block(block);
  }

  private feet() {
    const { doc, record } = this;
    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      doc.setPage(page);
      doc.setDrawColor(...RULE);
      doc.setLineWidth(0.25);
      doc.line(LEFT, FOOT, RIGHT, FOOT);
      setText(doc, 6.5, MUTED);
      doc.text(FSP_LINE, LEFT, FOOT + 4.5);
      doc.text(`Page ${page} of ${pages}`, RIGHT, FOOT + 4.5, { align: 'right' });
      if (record.draft) {
        setText(doc, 6.5, ACCENT, 'bold');
        doc.text('DRAFT, NOT YET ISSUED', LEFT, FOOT + 8.5);
      }
    }
  }

  write(): RecordPdf {
    this.title();
    for (const section of this.record.sections) this.section(section);
    this.feet();
    return {
      bytes: new Uint8Array(this.doc.output('arraybuffer') as ArrayBuffer),
      pages: this.doc.getNumberOfPages(),
      places: this.places,
    };
  }
}

export const renderRecordPdf = (record: AdviceDocument): RecordPdf => new Writer(record).write();
