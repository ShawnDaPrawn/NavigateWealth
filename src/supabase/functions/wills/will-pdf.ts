/**
 * The will as a PDF, ready to print and sign in ink.
 *
 * A will is read by an executor, a bank and the Master's office, years after
 * it was written, on paper. So the page is plain: a serif face (embedded,
 * see `will-pdf-fonts.ts`), numbered clauses, wide margins. The nod to Navigate Wealth is two colours from the
 * brand (ink for the text, violet for the clause numbers, one short rule and
 * the verification code) and nothing else: no logo, no cover.
 *
 * What the layout guarantees:
 *
 *   - Every page but the last has a place at the foot for the testator and
 *     both witnesses to sign, and says which page of how many it is. The
 *     Wills Act wants every page signed, and a page that could be swapped is
 *     how a will is attacked.
 *   - The signatures follow the text on the same page. If the text ends too
 *     low for them, the end of the last clause moves over with them, so the
 *     signing page is never a page with no will on it.
 *   - A heading is never left at the foot of a page, nor a single line of a
 *     paragraph at the foot or the head of one.
 *   - A character the typeface cannot print stops the PDF. It is never
 *     replaced or dropped: a name with a letter missing is a different name.
 *
 * A draft and the issued will are laid out the same, so the client reviews
 * the pages they will sign. A draft says "not for signing" on every page and
 * carries no verification code.
 */
import { degrees, PDFDocument, rgb } from 'npm:pdf-lib@1.17.1';
import type { PDFFont, PDFPage, RGB } from 'npm:pdf-lib@1.17.1';

import type { WrittenWill } from '../../../shared/wills/index.ts';
import { embedWillFonts, type WillFonts as Fonts } from './will-pdf-fonts.ts';

export interface WillPdfOptions {
  /** The testator's full name, for the foot of each page and under their signature. */
  testatorName: string;
  /** Set for the issued will. Without it the PDF is a draft for review. */
  issue?: { code: string; verifyAt: string };
  /** Written into the file as its creation date. */
  createdAt: Date;
}

export interface WillPdf {
  bytes: Uint8Array;
  pages: number;
}

/** The will holds a character the typeface cannot print. */
export class UnprintableTextError extends Error {
  constructor(readonly characters: string[]) {
    super(`The will has characters that cannot be printed: ${characters.join(' ')}`);
    this.name = 'UnprintableTextError';
  }
}

// A4, in points.
const PAGE = { width: 595.28, height: 841.89 } as const;
const MARGIN = 72;
const LEFT = MARGIN;
const RIGHT = PAGE.width - MARGIN;
const WIDTH = RIGHT - LEFT;
const TOP = PAGE.height - MARGIN;
/** The text stops here; the signing strip and the footer are below it. */
const BODY_BOTTOM = 128;
const CAPACITY = TOP - BODY_BOTTOM;

const BODY_SIZE = 10.5;
const LINE = 15.5;
/** Where a paragraph's text starts; its number sits in the margin this leaves. */
const PARAGRAPH_INDENT = 34;

const INK = rgb(13 / 255, 22 / 255, 38 / 255); // #0D1626
const VIOLET = rgb(109 / 255, 40 / 255, 217 / 255); // #6D28D9
const MUTED = rgb(92 / 255, 99 / 255, 112 / 255);
const HAIRLINE = rgb(205 / 255, 202 / 255, 194 / 255);

/** One line of the page, or one gap: the unit pages are filled with. */
interface Row {
  height: number;
  /** The next row comes with this one: it is never the last on a page. */
  glue: boolean;
  /** A gap. One that would open a page is left out. */
  gap: boolean;
  /** Part of the signing block, as against the will's text. */
  signing: boolean;
  breakBefore?: boolean;
  draw(page: PDFPage, top: number): void;
}

/**
 * Text as it is printed: on one line, and with each accented letter as one
 * character. A letter typed as a base letter and a separate accent is the same
 * letter, and the typeface has it only in its single form.
 */
const tidy = (text: string): string =>
  text
    .normalize('NFC')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();

/** Breaks text into lines no wider than `width`. A word too long for a line is cut. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  const fits = (candidate: string) => font.widthOfTextAtSize(candidate, size) <= width;
  for (let word of tidy(text).split(' ')) {
    while (!fits(word)) {
      let cut = word.length - 1;
      while (cut > 1 && !fits(word.slice(0, cut))) cut -= 1;
      if (line) lines.push(line);
      lines.push(word.slice(0, cut));
      line = '';
      word = word.slice(cut);
    }
    const joined = line ? `${line} ${word}` : word;
    if (fits(joined)) {
      line = joined;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const gap = (height: number, signing = false): Row => ({
  height,
  glue: true,
  gap: true,
  signing,
  draw: () => {},
});

interface TextStyle {
  font: PDFFont;
  size?: number;
  color?: RGB;
  x?: number;
  signing?: boolean;
}

function textRow(text: string, style: TextStyle, height = LINE): Row {
  const size = style.size ?? BODY_SIZE;
  return {
    height,
    glue: false,
    gap: false,
    signing: style.signing ?? false,
    draw: (page, top) =>
      page.drawText(text, {
        x: style.x ?? LEFT,
        y: top - size,
        size,
        font: style.font,
        color: style.color ?? INK,
      }),
  };
}

/**
 * A paragraph as rows. Its first line is kept with its second, and its last
 * with the one before it, so neither is alone on a page.
 */
function paragraphRows(text: string, style: TextStyle, label?: string): Row[] {
  const x = style.x ?? LEFT;
  const lines = wrap(text, style.font, style.size ?? BODY_SIZE, RIGHT - x);
  const rows = lines.map((line) => textRow(line, { ...style, x }));
  if (label && rows.length > 0) {
    const first = rows[0];
    rows[0] = {
      ...first,
      draw: (page, top) => {
        page.drawText(label, {
          x: LEFT,
          y: top - BODY_SIZE,
          size: BODY_SIZE,
          font: style.font,
          color: VIOLET,
        });
        first.draw(page, top);
      },
    };
  }
  if (rows.length > 1) rows[0].glue = true;
  if (rows.length > 2) rows[rows.length - 2].glue = true;
  return rows;
}

const rule = (
  page: PDFPage,
  x: number,
  y: number,
  width: number,
  color: RGB = INK,
  thickness = 0.6,
) => page.drawLine({ start: { x, y }, end: { x: x + width, y }, thickness, color });

/**
 * The title block that opens the will. The title is set as ordinary text, not
 * letter-spaced: a viewer reads spaced capitals back as single letters, and a
 * will should be found by a search for its own title.
 */
function titleRows(title: string, fonts: Fonts): Row[] {
  const size = 18;
  const text = title.toUpperCase();
  const width = fonts.bold.widthOfTextAtSize(text, size);
  return [
    {
      height: 20,
      glue: true,
      gap: false,
      signing: false,
      draw: (page, top) => rule(page, (PAGE.width - 44) / 2, top - 4, 44, VIOLET, 2),
    },
    {
      ...textRow(text, { font: fonts.bold, size, x: (PAGE.width - width) / 2 }, 30),
      glue: true,
    },
    gap(18),
  ];
}

/** A line to write on, with what goes on it named underneath. */
function fieldRow(
  height: number,
  fields: Array<{ x: number; width: number; label: string }>,
  fonts: Fonts,
): Row {
  return {
    height,
    glue: true,
    gap: false,
    signing: true,
    draw: (page, top) => {
      for (const field of fields) {
        rule(page, field.x, top - height + 12, field.width);
        if (!field.label) continue;
        page.drawText(field.label, {
          x: field.x,
          y: top - height + 2,
          size: 7.5,
          font: fonts.small,
          color: MUTED,
        });
      }
    },
  };
}

/** "Signed at ____ on this ____ day of ____ 20__", with lines to write on. */
function placeAndDateRow(fonts: Fonts): Row {
  // Words, and between them the share of the line each blank takes.
  const parts: Array<string | number> = [
    'Signed at',
    0.46,
    'on this',
    0.12,
    'day of',
    0.32,
    '20',
    0.1,
  ];
  const space = 5;
  const words = parts.filter((part): part is string => typeof part === 'string');
  const wordsWidth = words.reduce(
    (sum, word) => sum + fonts.body.widthOfTextAtSize(word, BODY_SIZE),
    0,
  );
  const blanks = WIDTH - wordsWidth - space * (parts.length - 1);
  return {
    height: LINE + 6,
    glue: true,
    gap: false,
    signing: true,
    draw: (page, top) => {
      let x = LEFT;
      const y = top - BODY_SIZE - 4;
      for (const part of parts) {
        if (typeof part === 'number') {
          rule(page, x, y - 1.5, blanks * part);
          x += blanks * part + space;
        } else {
          page.drawText(part, { x, y, size: BODY_SIZE, font: fonts.body, color: INK });
          x += fonts.body.widthOfTextAtSize(part, BODY_SIZE) + space;
        }
      }
    },
  };
}

/** Where the testator and the two witnesses sign in full. Kept on one page. */
function signingRows(will: WrittenWill, testatorName: string, fonts: Fonts): Row[] {
  const column = (WIDTH - 28) / 2;
  const second = LEFT + column + 28;
  const both = (label: (n: number) => string) => [
    { x: LEFT, width: column, label: label(1) },
    { x: second, width: column, label: label(2) },
  ];
  const statement = (text: string) =>
    paragraphRows(text, { font: fonts.body, signing: true }).map((row) => ({ ...row, glue: true }));

  const rows: Row[] = [
    gap(20, true),
    ...statement(will.attestation.testator),
    gap(10, true),
    placeAndDateRow(fonts),
    fieldRow(52, [{ x: LEFT, width: column, label: 'Signature of the testator' }], fonts),
    // The name is the testator's identity: printed whole, on as many lines as it takes.
    ...wrap(testatorName, fonts.bold, 10, WIDTH).map((line) => ({
      ...textRow(line, { font: fonts.bold, size: 10, signing: true }, 14),
      glue: true,
    })),
    gap(20, true),
    ...statement(will.attestation.witnesses),
    fieldRow(
      50,
      both((n) => `Signature of witness ${n}`),
      fonts,
    ),
    fieldRow(
      30,
      both(() => 'Full name'),
      fonts,
    ),
    fieldRow(
      30,
      both(() => 'Identity number'),
      fonts,
    ),
    fieldRow(
      30,
      both(() => 'Address'),
      fonts,
    ),
    fieldRow(
      26,
      both(() => ''),
      fonts,
    ),
  ];
  rows[rows.length - 1].glue = false;
  return rows;
}

interface Flow {
  rows: Row[];
  /** Where the last paragraph of the will's text starts, and how many lines it has. */
  lastParagraph: { start: number; lines: number };
  signingStart: number;
}

function flowOf(will: WrittenWill, testatorName: string, fonts: Fonts): Flow {
  const rows: Row[] = [...titleRows(will.title, fonts)];
  const opening = paragraphRows(will.opening, { font: fonts.body });
  let lastParagraph = { start: rows.length, lines: opening.length };
  rows.push(...opening);

  for (const clause of will.clauses) {
    rows.push(gap(15));
    const heading = wrap(
      clause.heading.toUpperCase(),
      fonts.bold,
      BODY_SIZE,
      WIDTH - PARAGRAPH_INDENT,
    );
    heading.forEach((line, index) => {
      const row = textRow(line, { font: fonts.bold, x: LEFT + PARAGRAPH_INDENT });
      rows.push({
        ...row,
        glue: true,
        draw: (page, top) => {
          if (index === 0) {
            page.drawText(`${clause.number}.`, {
              x: LEFT,
              y: top - BODY_SIZE,
              size: BODY_SIZE,
              font: fonts.bold,
              color: VIOLET,
            });
          }
          row.draw(page, top);
        },
      });
    });
    rows.push(gap(3));
    clause.paragraphs.forEach((paragraph, index) => {
      if (index > 0) rows.push({ ...gap(6), glue: false });
      const lines = paragraphRows(
        paragraph,
        { font: fonts.body, x: LEFT + PARAGRAPH_INDENT },
        `${clause.number}.${index + 1}`,
      );
      lastParagraph = { start: rows.length, lines: lines.length };
      rows.push(...lines);
    });
  }

  const signingStart = rows.length;
  rows.push(...signingRows(will, testatorName, fonts));
  return { rows, lastParagraph, signingStart };
}

/**
 * Fills pages with rows. Rows joined by `glue` move to the next page together
 * when they do not fit; a run taller than a page is simply broken where it
 * must be.
 */
function paginate(rows: Row[]): Row[][] {
  const pages: Row[][] = [[]];
  let used = 0;
  const turn = () => {
    pages.push([]);
    used = 0;
  };
  let index = 0;
  while (index < rows.length) {
    let end = index;
    let height = 0;
    do {
      height += rows[end].height;
      end += 1;
    } while (end < rows.length && rows[end - 1].glue);

    if (used > 0 && (rows[index].breakBefore || used + height > CAPACITY)) turn();
    for (const row of rows.slice(index, end)) {
      if (used > 0 && used + row.height > CAPACITY) turn();
      if (row.gap && used === 0) continue;
      pages[pages.length - 1].push(row);
      used += row.height;
    }
    index = end;
  }
  return pages;
}

/**
 * The pages, with the signatures on a page that also carries the end of the
 * will. When the text ends too low for the signing block, the block would open
 * a page of its own; the last lines of the last clause are moved over with it.
 */
function pagesOf(flow: Flow): Row[][] {
  const pages = paginate(flow.rows);
  const signingPage = pages.find((page) => page.some((row) => row.signing)) ?? [];
  if (signingPage.some((row) => !row.signing)) return pages;

  const { start, lines } = flow.lastParagraph;
  // A long paragraph gives up its last four lines; a short one moves whole,
  // with the heading that is glued to it.
  let from = lines > 5 ? start + lines - 4 : start;
  if (lines <= 5) while (from > 0 && flow.rows[from - 1].glue) from -= 1;
  const rows = flow.rows.map((row, index) => ({
    ...row,
    breakBefore: index === from,
    glue: index >= from && index < flow.signingStart ? true : row.glue,
  }));
  return paginate(rows);
}

function drawDraftMark(page: PDFPage, fonts: Fonts): void {
  page.drawText('DRAFT', {
    x: 178,
    y: 232,
    size: 138,
    font: fonts.bold,
    color: INK,
    opacity: 0.05,
    rotate: degrees(52),
  });
}

/** A footer line cut to the width it has, ending in an ellipsis when it is cut. */
function fitted(text: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let cut = text.length;
  while (cut > 1 && font.widthOfTextAtSize(`${text.slice(0, cut)}…`, size) > width) cut -= 1;
  return `${text.slice(0, cut)}…`;
}

function drawFoot(
  page: PDFPage,
  fonts: Fonts,
  options: WillPdfOptions,
  position: { number: number; of: number },
): void {
  const last = position.number === position.of;

  // The full signatures are on the last page; every other page is signed here.
  if (!last) {
    const width = (WIDTH - 2 * 24) / 3;
    ['Testator', 'Witness 1', 'Witness 2'].forEach((label, index) => {
      const x = LEFT + index * (width + 24);
      rule(page, x, 96, width);
      page.drawText(label, { x, y: 86, size: 7.5, font: fonts.small, color: MUTED });
    });
  }

  rule(page, LEFT, 66, WIDTH, HAIRLINE, 0.6);
  const pageOf = `Page ${position.number} of ${position.of}`;
  const pageOfWidth = fonts.small.widthOfTextAtSize(pageOf, 8);
  // In the will's own typeface: it carries a name.
  page.drawText(
    fitted(`Last Will and Testament of ${tidy(options.testatorName)}`, fonts.body, 8, WIDTH),
    {
      x: LEFT,
      y: 52,
      size: 8,
      font: fonts.body,
      color: MUTED,
    },
  );
  page.drawText(pageOf, { x: RIGHT - pageOfWidth, y: 40, size: 8, font: fonts.small, color: INK });

  if (!options.issue) {
    page.drawText('Draft for review. Not for signing.', {
      x: LEFT,
      y: 40,
      size: 8,
      font: fonts.small,
      color: VIOLET,
    });
    return;
  }
  const label = 'Verification code ';
  const labelWidth = fonts.small.widthOfTextAtSize(label, 8);
  const codeWidth = fonts.code.widthOfTextAtSize(options.issue.code, 8.5);
  page.drawText(label, { x: LEFT, y: 40, size: 8, font: fonts.small, color: MUTED });
  page.drawText(options.issue.code, {
    x: LEFT + labelWidth,
    y: 40,
    size: 8.5,
    font: fonts.code,
    color: VIOLET,
  });
  page.drawText(`  Check it at ${options.issue.verifyAt}`, {
    x: LEFT + labelWidth + codeWidth,
    y: 40,
    size: 8,
    font: fonts.small,
    color: MUTED,
  });
}

/** Every piece of text the PDF prints, for the check that it can all be printed. */
function everyText(will: WrittenWill, options: WillPdfOptions): string[] {
  return [
    will.title,
    will.opening,
    ...will.clauses.flatMap((clause) => [clause.heading, ...clause.paragraphs]),
    will.attestation.testator,
    will.attestation.witnesses,
    options.testatorName,
    options.issue?.code ?? '',
    options.issue?.verifyAt ?? '',
  ];
}

function assertPrintable(texts: string[], font: PDFFont): void {
  const printable = new Set(font.getCharacterSet());
  const missing = new Set<string>();
  for (const character of texts.map(tidy).join('')) {
    if (!printable.has(character.codePointAt(0) ?? 0)) missing.add(character);
  }
  if (missing.size > 0) throw new UnprintableTextError([...missing]);
}

export async function renderWillPdf(will: WrittenWill, options: WillPdfOptions): Promise<WillPdf> {
  const doc = await PDFDocument.create();
  const fonts = await embedWillFonts(doc);
  // Regular and bold are cut to the same letters (scripts/wills/build-will-fonts.py).
  assertPrintable(everyText(will, options), fonts.body);

  const pages = pagesOf(flowOf(will, tidy(options.testatorName), fonts));
  pages.forEach((rows, index) => {
    const page = doc.addPage([PAGE.width, PAGE.height]);
    if (!options.issue) drawDraftMark(page, fonts);
    let top = TOP;
    for (const row of rows) {
      row.draw(page, top);
      top -= row.height;
    }
    drawFoot(page, fonts, options, { number: index + 1, of: pages.length });
  });

  doc.setTitle(options.issue ? will.title : `${will.title} (draft)`);
  doc.setSubject(options.issue ? `Verification code ${options.issue.code}` : 'Draft for review');
  doc.setCreator('Navigate Wealth will builder');
  doc.setProducer('Navigate Wealth will builder');
  doc.setCreationDate(options.createdAt);
  doc.setModificationDate(options.createdAt);

  return { bytes: await doc.save(), pages: pages.length };
}
