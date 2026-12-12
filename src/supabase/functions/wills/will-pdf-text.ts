/**
 * The will's text, measured and broken into lines for the PDF.
 */
import type { PDFFont } from 'npm:pdf-lib@1.17.1';

/**
 * Text as it is printed: on one line, and with each accented letter as one
 * character. A letter typed as a base letter and a separate accent is the same
 * letter, and the typeface has it only in its single form.
 */
export const tidy = (text: string): string =>
  text
    .normalize('NFC')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();

/**
 * Widths already measured, for a font at size 1. Measuring shapes the text,
 * which is the slow part of a page, and a will repeats most of its words.
 */
const measured = new WeakMap<PDFFont, Map<string, number>>();

function widthOf(text: string, font: PDFFont, size: number): number {
  let widths = measured.get(font);
  if (!widths) {
    widths = new Map();
    measured.set(font, widths);
  }
  let width = widths.get(text);
  if (width === undefined) {
    width = font.widthOfTextAtSize(text, 1);
    widths.set(text, width);
  }
  return width * size;
}

/**
 * Breaks text into lines no wider than `width`. A word too long for a line is
 * cut. A line is as wide as its words and the spaces between them, since the
 * text is set without kerning across a space, so each word is measured once.
 */
export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  const space = widthOf(' ', font, size);
  let line = '';
  let lineWidth = 0;
  for (let word of tidy(text).split(' ')) {
    let wordWidth = widthOf(word, font, size);
    while (wordWidth > width) {
      let cut = word.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > width) cut -= 1;
      if (line) lines.push(line);
      lines.push(word.slice(0, cut));
      line = '';
      lineWidth = 0;
      word = word.slice(cut);
      wordWidth = widthOf(word, font, size);
    }
    if (!line) {
      line = word;
      lineWidth = wordWidth;
    } else if (lineWidth + space + wordWidth <= width) {
      line = `${line} ${word}`;
      lineWidth += space + wordWidth;
    } else {
      lines.push(line);
      line = word;
      lineWidth = wordWidth;
    }
  }
  if (line) lines.push(line);
  return lines;
}
