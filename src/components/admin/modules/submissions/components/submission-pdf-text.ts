/** The text of the submission PDF. It is set in the fonts every PDF reader has. */
import type { PDFFont } from 'pdf-lib';

/**
 * Those fonts hold the letters of Western Europe, and one other character stops
 * the whole file. It becomes its plain letter, or a question mark.
 */
export function printable(text: string, font: PDFFont): string {
  const known = new Set(font.getCharacterSet());
  const has = (letter: string) => known.has(letter.codePointAt(0) ?? 0);
  return Array.from(text.normalize('NFC'), (letter) => {
    if (has(letter)) return letter;
    if (/\s/.test(letter)) return ' ';
    if (/\p{M}|\p{Cf}/u.test(letter)) return ''; // accents and joiners on their own
    const plain = letter.normalize('NFKD').charAt(0);
    return has(plain) ? plain : '?';
  }).join('');
}

/** The lines a text takes in a column, with the sender's own line breaks kept. */
export function wrapText(text: string, size: number, font: PDFFont, maxWidth: number): string[] {
  const fits = (line: string) => font.widthOfTextAtSize(line, size) <= maxWidth;
  const lines: string[] = [];
  for (const paragraph of text.trim().split(/\r\n?|\n/)) {
    let line = '';
    for (let word of printable(paragraph, font).split(' ')) {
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
