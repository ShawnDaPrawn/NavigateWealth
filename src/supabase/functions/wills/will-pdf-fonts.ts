/**
 * The typefaces of the will PDF.
 *
 * The will's own words are set in Noto Serif, which is embedded in the file:
 * it has every letter South Africa's languages are written with, among them
 * the Tshivenda ṱ, ḓ, ḽ, ṋ and ṅ and the Afrikaans ŉ, which the typefaces
 * built into PDF readers do not. It is embedded whole, not cut down to the
 * letters one will uses: the file is kept for decades and must not depend on
 * a subsetting step having been right.
 *
 * The labels under the signing lines and the verification code are words the
 * builder wrote itself, in plain letters, and use the built-in faces.
 */
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import { StandardFonts } from 'npm:pdf-lib@1.17.1';
import type { PDFDocument, PDFFont } from 'npm:pdf-lib@1.17.1';

import { NOTO_SERIF_BOLD, NOTO_SERIF_REGULAR } from './fonts/noto-serif.ts';

export interface WillFonts {
  /** The will's text, and anything that carries a person's name. */
  body: PDFFont;
  bold: PDFFont;
  /** Labels the builder wrote: "Signature of witness 1", "Page 2 of 3". */
  small: PDFFont;
  /** The verification code. */
  code: PDFFont;
}

const bytesOf = (base64: string): Uint8Array =>
  Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));

export async function embedWillFonts(doc: PDFDocument): Promise<WillFonts> {
  doc.registerFontkit(fontkit);
  return {
    body: await doc.embedFont(bytesOf(NOTO_SERIF_REGULAR), { subset: false }),
    bold: await doc.embedFont(bytesOf(NOTO_SERIF_BOLD), { subset: false }),
    small: await doc.embedFont(StandardFonts.Helvetica),
    code: await doc.embedFont(StandardFonts.CourierBold),
  };
}
