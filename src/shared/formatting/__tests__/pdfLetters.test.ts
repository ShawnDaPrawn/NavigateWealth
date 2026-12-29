import { describe, expect, it } from 'vitest';
import { jsPDF } from 'jspdf';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { readPdfPages } from '@/test/pdfText';
import { drawsAnyText, pdfLetters, takesAnyText } from '../pdfLetters';

/** Characters people and models really write, and ones from all over Unicode. */
const HARD =
  'Mulalo Ṋetshiavha \u202a+27 82 000 0000\u202c ≥ 5% → −R1\u202f000 ✓ ☐ ﬁve ⅓ 👍🏽 🇿🇦 漢字 عربي ŉ a\u200bb';

describe('pdfLetters', () => {
  it.each([
    ['R1 000 – “quoted” ‘x’ € š ž … • — ™ Zoë', 'R1 000 – “quoted” ‘x’ € š ž … • — ™ Zoë'],
    ['Mulalo Ṋetshiavha', 'Mulalo Netshiavha'],
    ['Ḓakalo Ṱhivhilaeli', 'Dakalo Thivhilaeli'],
    ['Zoe\u0308', 'Zoë'],
    ['Dis ŉ will', 'Dis ’n will'],
    ['\u202a+27 82 000 0000\u202c', '+27 82 000 0000'],
    ['zero\u200bwidth, so\u00adft and \ufeffmarked', 'zerowidth, soft and marked'],
    ['R1\u00a0000\u202f000\u2009000', 'R1 000 000 000'],
    ['growth ≥ 5% and ≤ 8%, ≈ 6%', 'growth >= 5% and <= 8%, ~ 6%'],
    ['cash → fund', 'cash -> fund'],
    ['−R500 and non\u2011breaking', '-R500 and non-breaking'],
    ['☐ Sign ☑ Date ✔ Witness', '[ ] Sign [x] Date [x] Witness'],
    ['ﬁnancial ofﬁce ⅓', 'financial office 1/3'],
    ['Well done 👍🏽🇿🇦!', 'Well done !'],
    ['漢字', '??'],
    ['two\nlines\tand a tab', 'two\nlines and a tab'],
  ])('writes %j as %j', (text, letters) => {
    expect(pdfLetters(text)).toBe(letters);
  });

  it('writes nothing that the built-in fonts do not have', async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    const has = new Set(font.getCharacterSet());
    const missing = new Set<string>();
    for (let code = 0x20; code <= 0x2fff; code += 1) {
      for (const char of pdfLetters(String.fromCodePoint(code)))
        if (!has.has(char.codePointAt(0)!)) missing.add(char);
    }
    expect([...missing]).toEqual([]);
  });

  it('keeps every character the fonts do have', async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    const changed = font
      .getCharacterSet()
      .map((code) => String.fromCodePoint(code))
      .filter((char) => pdfLetters(char) !== char);
    // A hard space is drawn as a space, a soft hyphen not at all.
    expect(changed.filter((char) => char !== '\u00a0' && char !== '\u00ad')).toEqual([]);
  });
});

describe('a document that takes any text', () => {
  it('is written by pdf-lib, which refuses it otherwise', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage();
    const plain = await pdf.embedFont(StandardFonts.HelveticaBold);
    expect(() => page.drawText(HARD, { font: plain })).toThrow(/WinAnsi cannot encode/);

    const font = takesAnyText(await pdf.embedFont(StandardFonts.Helvetica));
    page.drawText(HARD, { font, x: 20, y: 700, size: 8 });
    expect(font.widthOfTextAtSize('≥', 10)).toBeCloseTo(font.widthOfTextAtSize('>=', 10));
    const [text] = await readPdfPages((await pdf.save()).buffer as ArrayBuffer);
    expect(text).toContain('Mulalo Netshiavha +27 82 000 0000 >= 5% -> -R1 000 [x] [ ] five 1/3');
  });

  it('is written by jsPDF, which garbles the line otherwise', async () => {
    const read = async (doc: jsPDF) => (await readPdfPages(doc.output('arraybuffer')))[0];
    const plain = new jsPDF();
    plain.text(HARD, 10, 10);
    expect(await read(plain)).not.toContain('27 82 000 0000');

    const doc = drawsAnyText(new jsPDF());
    doc.text(HARD, 10, 10);
    doc.text(['First ≥', 'second →'], 10, 30);
    const text = await read(doc);
    expect(text).toContain('Mulalo Netshiavha +27 82 000 0000 >= 5% -> -R1 000 [x] [ ] five 1/3');
    expect(text).toContain('First >= second ->');
  });
});
