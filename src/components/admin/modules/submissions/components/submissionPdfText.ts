import inter from './Inter-regular.ttf?inline';
import type { PDFDocument, PDFFont, PDFPage, RGB } from 'pdf-lib';
import type { Submission } from '../types';

interface TextStyle {
  x: number;
  y: number;
  size: number;
  font: PDFFont;
  color: RGB;
}

// The built-in Helvetica faces only encode WinAnsi. For a record that needs
// more, use the app's existing jsPDF TrueType support to make one searchable
// text layer per page. Keep the same layout, artwork and page breaks.
async function unicodeLayer(width: number, height: number) {
  // Inter Regular is a static BMP subset of the brand's Inter.ttf (no GSUB,
  // GPOS or hinting). Copyright and SIL OFL 1.1 are in the font's name table
  // and brand-source/true-north-2026-12/source/fonts/Inter-OFL.txt.
  const { jsPDF } = await import('jspdf');

  const doc = new jsPDF({ unit: 'pt', format: [width, height], putOnlyUsedFonts: true });
  doc.addFileToVFS('Inter.ttf', inter.slice(inter.indexOf(',') + 1));
  doc.addFont('Inter.ttf', 'Inter', 'normal');
  doc.setFont('Inter', 'normal');
  const metrics: { characterToGlyph: (code: number) => number } = doc.getFont().metadata;

  // jsPDF otherwise silently drops glyphs outside this font, including emoji.
  function printable(value: string) {
    return Array.from(value.normalize('NFC'), (ch) => {
      const cp = ch.codePointAt(0)!;
      if (cp === 0x149) return 'ʼn';
      if (cp < 65536 && metrics.characterToGlyph(cp)) return ch;
      return `[U+${cp.toString(16).toUpperCase().padStart(4, '0')}]`;
    }).join('');
  }

  return {
    printable,
    measure: (value: string, size: number) => doc.setFontSize(size).getTextWidth(value),
    draw(index: number, value: string, { x, y, size, color }: TextStyle) {
      if (index >= doc.getNumberOfPages()) doc.addPage();
      doc.setPage(index + 1);
      doc.setTextColor(255 * color.red, 255 * color.green, 255 * color.blue);
      doc.setFontSize(size).text(value, x, height - y);
    },
    async finish(output: PDFDocument) {
      const pages = output.getPages();
      const textPages = await output.embedPdf(
        new Uint8Array(doc.output('arraybuffer')),
        pages.map((_, i) => i),
      );
      pages.forEach((page, i) => page.drawPage(textPages[i]));
    },
  };
}

export async function submissionPdfText(
  output: PDFDocument,
  submission: Submission,
  regular: PDFFont,
) {
  const supported = new Set(regular.getCharacterSet());
  const needsUnicode = Array.from(JSON.stringify(submission)).some(
    (ch) => !supported.has(ch.codePointAt(0)!),
  );
  const { width, height } = output.getPage(0).getSize();
  const layer = needsUnicode ? await unicodeLayer(width, height) : undefined;

  function draw(page: PDFPage, value: string, style: TextStyle) {
    if (!value) return;
    if (layer) layer.draw(output.getPages().indexOf(page), value, style);
    else page.drawText(value, style);
  }

  function measure(value: string, size: number, font: PDFFont) {
    return layer ? layer.measure(value, size) : font.widthOfTextAtSize(value, size);
  }

  function wrap(text: string, size: number, font: PDFFont, maxWidth: number) {
    const lines: string[] = [];
    const fits = (value: string) => measure(value, size, font) <= maxWidth;
    for (const raw of text.split(/\r\n?|\n|\u2028|\u2029/u)) {
      const paragraph = raw.replace(/\t/g, '    ').replace(/\p{Cc}/gu, ' ');
      let line = '';
      for (const word of (layer?.printable(paragraph) ?? paragraph).split(' ')) {
        const candidate = line ? `${line} ${word}` : word;
        if (fits(candidate)) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        line = '';
        // A pasted reference or URL can be wider than a whole column.
        for (const ch of word) {
          if (line && !fits(line + ch)) {
            lines.push(line);
            line = '';
          }
          line += ch;
        }
      }
      lines.push(line);
    }
    return lines;
  }
  return { draw, wrap, measure, finish: () => layer?.finish(output) };
}
