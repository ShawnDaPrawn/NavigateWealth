/** The text of the submission PDF. It is set in the fonts every PDF reader has. */
import type { PDFFont } from 'pdf-lib';
import { pdfLetters } from '@/shared/formatting/pdfLetters';

/** The lines a text takes in a column, with the sender's own line breaks kept. */
export function wrapText(text: string, size: number, font: PDFFont, maxWidth: number): string[] {
  const fits = (line: string) => font.widthOfTextAtSize(line, size) <= maxWidth;
  const lines: string[] = [];
  for (const paragraph of text.trim().split(/\r\n?|\n/)) {
    let line = '';
    for (let word of pdfLetters(paragraph).split(' ')) {
      const longer = line ? `${line} ${word}` : word;
      if (fits(longer)) {
        line = longer;
        continue;
      }
      if (line) lines.push(line);
      // A web address has no space to break at.
      while (word.length > 1 && !fits(word)) {
        let cut = word.length - 1;
        while (cut > 1 && !fits(word.slice(0, cut))) cut -= 1;
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      line = word;
    }
    lines.push(line);
  }
  return lines;
}
