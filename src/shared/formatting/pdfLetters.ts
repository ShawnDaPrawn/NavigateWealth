/**
 * Any text, in the letters a PDF's built-in fonts have.
 *
 * Helvetica and Times are part of every PDF reader, but they hold only the 218
 * characters of Windows' Western European set. One character outside it is not
 * just missing from the page: pdf-lib refuses the whole document ("WinAnsi
 * cannot encode"), and jsPDF writes the whole line in an encoding the font
 * cannot show, so every letter of that line comes out wrong. It takes a "≥" in
 * a text a model wrote, a name such as Ṋetshiavha, or a phone number copied
 * from a contact card, which carries marks nobody sees.
 *
 * No imports: the server's documents use it as the app's do.
 */

/** What the fonts have, and the line breaks the libraries split on themselves. */
const HAS = /[\n\r\x20-\x7e\xa1-\xac\xae-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;
const HAS_ALL = new RegExp(`^${HAS.source}*$`);

/** What is written for a character they lack, where the sign itself has to be told. */
const INSTEAD = new Map<string, string>(
  (
    [
      ['-', '‐‑⁃−'],
      ['–', '‒'],
      ['—', '―'],
      ["'", 'ʹ′‛'],
      ['’', 'ʼ'],
      ['"', '″‟'],
      ['/', '⁄∕'],
      ['·', '∙⋅'],
      ['*', '∗'],
      ['•', '●○◦▪▫■□◆◇‣'],
      ['>=', '≥⩾'],
      ['<=', '≤⩽'],
      ['!=', '≠'],
      ['~', '≈∼'],
      ['->', '→➔➜➝➞➡'],
      ['<-', '←⬅'],
      ['<->', '↔'],
      ['=>', '⇒'],
      ['[ ]', '☐'],
      ['[x]', '☑☒✓✔✅'],
      ['x', '✗✘✕✖❌'],
      ['µ', 'μ'],
      ['l', 'ł'],
      ['L', 'Ł'],
      ['d', 'đ'],
      ['D', 'Đ'],
      ['h', 'ħ'],
      ['H', 'Ħ'],
      ['i', 'ı'],
      ['n', 'ŋ'],
      ['N', 'Ŋ'],
    ] as const
  ).flatMap(([instead, signs]) => [...signs].map((sign) => [sign, instead] as const)),
);

const A_SPACE = /[\t\p{Z}\u0085]/u;
/** Marks that are never seen by themselves: direction, joining, soft hyphens, accents left over. */
const UNSEEN = /[\p{C}\p{M}]/u;
const A_PICTURE = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]/u;

function inLetters(char: string): string {
  if (HAS.test(char)) return char;
  const instead = INSTEAD.get(char);
  if (instead !== undefined) return instead;
  if (A_SPACE.test(char)) return ' ';
  if (UNSEEN.test(char)) return '';
  // Ṋ is an N with a mark, ﬁ an f and an i, ⅓ a 1, a line and a 3.
  const parts = char.normalize('NFKD');
  if (parts !== char) return [...parts].map(inLetters).join('');
  return A_PICTURE.test(char) ? '' : '?';
}

export function pdfLetters(value: string): string {
  if (HAS_ALL.test(value)) return value;
  // Put together first: an e and its accent are one letter the fonts have.
  return [...value.normalize('NFC')].map(inLetters).join('');
}

/** As much of a jsPDF document as this needs. */
interface JsPdfLike {
  internal: {
    events: { subscribe(topic: string, callback: (...args: unknown[]) => void): string };
  };
}

const inPdfLetters = (text: unknown): unknown =>
  typeof text === 'string' ? pdfLetters(text) : Array.isArray(text) ? text.map(inPdfLetters) : text;

/** Has a new jsPDF document write every text in letters its fonts have, tables included. */
export function drawsAnyText<D extends JsPdfLike>(doc: D): D {
  doc.internal.events.subscribe('preProcessText', (payload) => {
    const drawn = payload as { text: unknown };
    drawn.text = inPdfLetters(drawn.text);
  });
  return doc;
}

/** As much of a pdf-lib font as this needs. */
interface PdfLibFontLike<Encoded> {
  encodeText(text: string): Encoded;
  widthOfTextAtSize(text: string, size: number): number;
}

/** Has one of pdf-lib's built-in fonts draw and measure any text. */
export function takesAnyText<Encoded, F extends PdfLibFontLike<Encoded>>(font: F): F {
  const encodeText = font.encodeText.bind(font);
  const widthOfTextAtSize = font.widthOfTextAtSize.bind(font);
  Object.assign(font, {
    encodeText: (text: string) => encodeText(pdfLetters(text)),
    widthOfTextAtSize: (text: string, size: number) => widthOfTextAtSize(pdfLetters(text), size),
  });
  return font;
}
