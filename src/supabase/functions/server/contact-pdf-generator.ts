/**
 * Contact Details PDF Generator
 *
 * Produces a base64-encoded PDF attachment using Navigate Wealth
 * branding that matches the BasePdfLayout visual language.
 *
 * Uses raw PDF 1.4 primitives — no external libraries required.
 * The output is suitable for SendGrid attachment (`content` field).
 */

import { createModuleLogger } from './stderr-logger.ts';
import { BRAND_LOGO_ON_INK_PNG } from '../../../shared/brand/brandLogoPng.ts';
import { pdfLetters } from '../../../shared/formatting/pdfLetters.ts';

const log = createModuleLogger('contact-pdf');

// ── Helpers ──────────────────────────────────────────────────────────────────

/** What the fonts' WinAnsi encoding keeps at 0x80 to 0x9f: a phone types ’ and — by itself. */
const WIN_ANSI = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';

/**
 * Escape special PDF text characters, in letters the fonts have.
 *
 * `encode` keeps only a character's last byte, which can be a bracket: `ĩ`
 * would end the text early and what follows it would be read as drawing
 * instructions.
 */
function pdfEscape(text: string): string {
  return pdfLetters(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/\r/g, '')
    .replace(/[^\0-\xff]/gu, (char) => `\\${(0x80 + WIN_ANSI.indexOf(char)).toString(8)}`);
}

/** Encode a JS string as a Uint8Array of Latin-1 bytes */
function encode(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    bytes[i] = text.charCodeAt(i) & 0xff;
  }
  return bytes;
}

/**
 * The header logo as a PDF image: the PNG's compressed pixel data (its IDAT
 * chunks) as a binary string, which a PDF reads as it is with FlateDecode and
 * the PNG predictor. Only an 8-bit RGB PNG with no alpha and no interlacing
 * can be carried this way, which is what BRAND_LOGO_ON_INK_PNG is. Null if the
 * data is not that shape: the header then sets the name in type.
 */
export function pngAsPdfImage(
  base64: string,
): { width: number; height: number; data: string } | null {
  try {
    const bin = atob(base64);
    if (!bin.startsWith('\x89PNG\r\n\x1a\n')) return null;
    const u32 = (at: number) =>
      ((bin.charCodeAt(at) << 24) |
        (bin.charCodeAt(at + 1) << 16) |
        (bin.charCodeAt(at + 2) << 8) |
        bin.charCodeAt(at + 3)) >>>
      0;
    let at = 8;
    let width = 0;
    let height = 0;
    let data = '';
    while (at + 8 <= bin.length) {
      const length = u32(at);
      const type = bin.slice(at + 4, at + 8);
      const body = at + 8;
      if (type === 'IHDR') {
        width = u32(body);
        height = u32(body + 4);
        const bitDepth = bin.charCodeAt(body + 8);
        const colourType = bin.charCodeAt(body + 9);
        const interlace = bin.charCodeAt(body + 12);
        if (bitDepth !== 8 || colourType !== 2 || interlace !== 0) return null;
      } else if (type === 'IDAT') {
        data += bin.slice(body, body + length);
      } else if (type === 'IEND') {
        break;
      }
      at = body + length + 4; // past the CRC
    }
    return width && height && data ? { width, height, data } : null;
  } catch {
    return null;
  }
}

const HEADER_LOGO = pngAsPdfImage(BRAND_LOGO_ON_INK_PNG.base64);

// ── Types ────────────────────────────────────────────────────────────────────

export interface ContactPdfData {
  formType: 'contact' | 'consultation' | 'quote';
  /** Displayed as PDF title */
  title: string;
  submittedAt: string;
  fields: { label: string; value: string }[];
  /** Optional long-form message (e.g. "Additional notes") */
  message?: string;
}

// ── PDF Generation ───────────────────────────────────────────────────────────

/**
 * Build a branded PDF (base64-encoded) from structured contact data.
 *
 * Layout:
 *   ┌──────────────────────────────────────────────┐
 *   │  NAVIGATE WEALTH              form type badge │
 *   │  ─────────────────────────────────────────── │
 *   │  Title                                        │
 *   │  Submitted: dd MMM yyyy HH:mm                 │
 *   │                                               │
 *   │  ┌─ Contact Details ────────────────────────┐ │
 *   │  │  Label: Value                            │ │
 *   │  │  ...                                     │ │
 *   │  └──────────────────────────────────────────┘ │
 *   │                                               │
 *   │  ┌─ Message ────────────────────────────────┐ │
 *   │  │  (if present)                            │ │
 *   │  └──────────────────────────────────────────┘ │
 *   │                                               │
 *   │  footer: Navigate Wealth · FSP 54606│
 *   └──────────────────────────────────────────────┘
 */
export function generateContactPdf(data: ContactPdfData): string {
  try {
    const pageWidth = 595.28; // A4 width in points (210mm)
    const pageHeight = 841.89; // A4 height in points (297mm)
    const margin = 50;
    const contentWidth = pageWidth - 2 * margin;

    // --- Build page content stream -------------------------------------------
    let y = pageHeight - margin; // Start from top

    const background = `1 1 1 rg\n0 0 ${pageWidth} ${pageHeight} re f\n`;
    const pages: string[] = [];
    let stream = background;

    /** Puts this page away with its footer and starts the next one. */
    function startPage(): void {
      pages.push(stream + footer(margin, pageWidth));
      stream = background;
      y = pageHeight - margin - 20;
    }

    // ── Header band ──────────────────────────────────────────────────────────
    const headerHeight = 60;
    const headerY = pageHeight - margin - headerHeight;
    // Ink header background: the colour the logo image is flattened onto
    stream += `0.051 0.086 0.149 rg\n`; // #0d1626
    stream += `${margin} ${headerY} ${contentWidth} ${headerHeight} re f\n`;

    if (HEADER_LOGO) {
      // The True North logo, reversed: 16pt high, its bottom on the old baseline.
      const logoH = 16;
      const logoW = (HEADER_LOGO.width / HEADER_LOGO.height) * logoH;
      stream += `q ${logoW.toFixed(2)} 0 0 ${logoH} ${margin + 20} ${headerY + 21} cm /Im1 Do Q\n`;
    } else {
      // Company name (white, bold)
      stream += `BT\n`;
      stream += `1 1 1 rg\n`;
      stream += `/F2 18 Tf\n`;
      stream += `${margin + 20} ${headerY + 22} Td\n`;
      stream += `(NAVIGATE WEALTH) Tj\n`;
      stream += `ET\n`;
    }

    // Form type badge (right-aligned)
    const badgeLabels: Record<string, string> = {
      contact: 'CONTACT ENQUIRY',
      consultation: 'CONSULTATION REQUEST',
      quote: 'QUOTE REQUEST',
    };
    const badgeText = badgeLabels[data.formType] || 'ENQUIRY';
    stream += `BT\n`;
    stream += `1 1 1 rg\n`;
    stream += `/F1 9 Tf\n`;
    stream += `${pageWidth - margin - 160} ${headerY + 25} Td\n`;
    stream += `(${pdfEscape(badgeText)}) Tj\n`;
    stream += `ET\n`;

    y = headerY - 30;

    // ── Title ────────────────────────────────────────────────────────────────
    // One line of words, whatever breaks were typed into a name or a product.
    for (const line of wordWrap(data.title.replace(/\s+/g, ' '), 50)) {
      stream += `BT\n`;
      stream += `0.067 0.094 0.153 rg\n`; // #111827
      stream += `/F2 16 Tf\n`;
      stream += `${margin} ${y} Td\n`;
      stream += `(${pdfEscape(line)}) Tj\n`;
      stream += `ET\n`;
      y -= 20;
    }

    // Submitted timestamp
    const formattedDate = formatTimestamp(data.submittedAt);
    stream += `BT\n`;
    stream += `0.42 0.45 0.50 rg\n`; // #6b7280
    stream += `/F1 10 Tf\n`;
    stream += `${margin} ${y} Td\n`;
    stream += `(Submitted: ${pdfEscape(formattedDate)}) Tj\n`;
    stream += `ET\n`;
    y -= 15;

    // Divider line
    stream += `0.898 0.906 0.922 RG\n`; // #e5e7eb
    stream += `1 w\n`;
    stream += `${margin} ${y} m ${pageWidth - margin} ${y} l S\n`;
    y -= 25;

    // ── Contact Details section ──────────────────────────────────────────────
    // Section header
    stream += `BT\n`;
    stream += `0.427 0.157 0.851 rg\n`; // purple
    stream += `/F2 12 Tf\n`;
    stream += `${margin} ${y} Td\n`;
    stream += `(Contact Details) Tj\n`;
    stream += `ET\n`;
    y -= 8;

    // Purple underline for section
    stream += `0.427 0.157 0.851 RG\n`;
    stream += `1.5 w\n`;
    stream += `${margin} ${y} m ${margin + 120} ${y} l S\n`;
    y -= 20;

    // Detail rows, one entry per printed line. A full quote has more of them than
    // one page holds, so they continue on the next.
    const labelX = margin + 10;
    const valueX = margin + 190;
    const detailLines = data.fields.flatMap(({ label, value }) => {
      const labels = wrapValue(`${label}:`, 32);
      const texts = wrapValue(value, 50);
      const count = Math.max(labels.length, texts.length);
      return Array.from({ length: count }, (_, i) => ({
        label: labels[i] ?? '',
        text: texts[i] ?? '',
        height: i < count - 1 ? 14 : 28, // tighter line spacing for wraps
      }));
    });
    const floor = margin + 140; // leave room for message/banner/footer

    for (let next = 0; next < detailLines.length;) {
      // Whenever not one more line fits, the first one included: without room
      // for a line this loop would never end.
      if (y < floor) startPage();
      const onThisPage: typeof detailLines = [];
      let height = 0;
      while (next < detailLines.length && y - height >= floor) {
        height += detailLines[next].height;
        onThisPage.push(detailLines[next++]);
      }

      stream += `0.976 0.98 0.984 rg\n`; // #f9fafb
      stream += `${margin} ${y - height + 10} ${contentWidth} ${height + 5} re f\n`;
      // Border
      stream += `0.898 0.906 0.922 RG\n`;
      stream += `0.5 w\n`;
      stream += `${margin} ${y - height + 10} ${contentWidth} ${height + 5} re S\n`;

      for (const line of onThisPage) {
        if (line.label) {
          stream += `BT\n`;
          stream += `0.42 0.45 0.50 rg\n`; // muted for label
          stream += `/F2 10 Tf\n`;
          stream += `${labelX} ${y} Td\n`;
          stream += `(${pdfEscape(line.label)}) Tj\n`;
          stream += `ET\n`;
        }
        stream += `BT\n`;
        stream += `0.067 0.094 0.153 rg\n`; // dark for value
        stream += `/F1 10 Tf\n`;
        stream += `${valueX} ${y} Td\n`;
        stream += `(${pdfEscape(line.text)}) Tj\n`;
        stream += `ET\n`;
        y -= line.height;
      }
    }

    y -= 15;

    // ── Message section (if present) ─────────────────────────────────────────
    if (data.message && data.message.trim()) {
      if (y < margin + 200) startPage();
      stream += `BT\n`;
      stream += `0.427 0.157 0.851 rg\n`;
      stream += `/F2 12 Tf\n`;
      stream += `${margin} ${y} Td\n`;
      stream += `(Message) Tj\n`;
      stream += `ET\n`;
      y -= 8;

      stream += `0.427 0.157 0.851 RG\n`;
      stream += `1.5 w\n`;
      stream += `${margin} ${y} m ${margin + 60} ${y} l S\n`;
      y -= 18;

      /**
       * Word-wrap the message, then cap it to what actually fits.
       *
       * The field loop above guards with `if (y < margin + 140) break;`. This
       * loop had no guard, so a long enquiry kept decrementing `y` past zero:
       * the overflowing lines were still written into the content stream, at
       * NEGATIVE coordinates, where no reader draws them. A 1,000-word message
       * lost 29 lines that way and took the Action Required banner off-page
       * with it, and nothing looked wrong — the PDF opened and appeared
       * complete.
       *
       * The full text is always in the email body this PDF is attached to
       * (see `sendContactFormAdminNotification`), so the truncation is not data
       * loss. It was a document that stopped without saying so. The marker
       * below says so.
       *
       * The floor leaves room for the banner (40pt + 20pt spacing) and the
       * fixed footer, both of which are drawn from whatever `y` has become.
       */
      const MESSAGE_FLOOR = margin + 130;
      const allLines = wordWrap(data.message.trim(), 80);
      const maxLines = Math.max(1, Math.floor((y - MESSAGE_FLOOR) / 16));
      const truncated = allLines.length > maxLines;
      // One slot is kept for the marker when truncating.
      const lines = truncated ? allLines.slice(0, Math.max(1, maxLines - 1)) : allLines;
      const msgHeight = (lines.length + (truncated ? 1 : 0)) * 16 + 20;

      // Background
      stream += `0.976 0.98 0.984 rg\n`;
      stream += `${margin} ${y - msgHeight + 15} ${contentWidth} ${msgHeight} re f\n`;
      // Left purple border
      stream += `0.427 0.157 0.851 RG\n`;
      stream += `2 w\n`;
      stream += `${margin} ${y - msgHeight + 15} m ${margin} ${y + 15} l S\n`;

      for (const line of lines) {
        stream += `BT\n`;
        stream += `0.067 0.094 0.153 rg\n`;
        stream += `/F1 10 Tf\n`;
        stream += `${margin + 12} ${y} Td\n`;
        stream += `(${pdfEscape(line)}) Tj\n`;
        stream += `ET\n`;
        y -= 16;
      }

      if (truncated) {
        // Plain ASCII on purpose: `encode()` writes `charCodeAt(i) & 0xff`, so a
        // typographic ellipsis (U+2026) would be truncated to a stray byte.
        const omitted = allLines.length - lines.length;
        const note = `... ${omitted} more line${omitted === 1 ? '' : 's'} - full message is in the email body`;
        stream += `BT\n`;
        stream += `0.42 0.45 0.50 rg\n`;
        stream += `/F1 9 Tf\n`;
        stream += `${margin + 12} ${y} Td\n`;
        stream += `(${pdfEscape(note)}) Tj\n`;
        stream += `ET\n`;
        y -= 16;
      }

      y -= 20;
    }

    // ── Action Required banner ───────────────────────────────────────────────
    y -= 10;
    const bannerHeight = 40;
    // Amber background
    stream += `0.996 0.953 0.78 rg\n`; // #fef3c7
    stream += `${margin} ${y - bannerHeight + 15} ${contentWidth} ${bannerHeight} re f\n`;
    // Amber border
    stream += `0.984 0.749 0.141 RG\n`; // #fbbf24
    stream += `0.5 w\n`;
    stream += `${margin} ${y - bannerHeight + 15} ${contentWidth} ${bannerHeight} re S\n`;

    stream += `BT\n`;
    stream += `0.573 0.251 0.055 rg\n`; // #92400e
    stream += `/F2 10 Tf\n`;
    stream += `${margin + 15} ${y - 5} Td\n`;
    stream += `(Action Required: Please respond to this enquiry within 24 hours.) Tj\n`;
    stream += `ET\n`;

    pages.push(stream + footer(margin, pageWidth));

    // --- Assemble PDF objects ------------------------------------------------
    const objects: string[] = [];

    function addObject(content: string): number {
      const objNum = objects.length + 1;
      objects.push(`${objNum} 0 obj\n${content}\nendobj\n`);
      return objNum;
    }

    // The fonts and the logo are objects 3 to 5; each page is two objects after them.
    const firstPage = HEADER_LOGO ? 6 : 5;

    // Object 1: Catalog
    addObject(`<< /Type /Catalog /Pages 2 0 R >>`);

    // Object 2: Pages
    addObject(
      `<< /Type /Pages /Kids [${pages.map((_, i) => `${firstPage + 2 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    );

    // Object 3: Font (Helvetica)
    addObject(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`);

    // Object 4: Font (Helvetica-Bold)
    addObject(
      `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`,
    );

    // Object 5: the header logo
    if (HEADER_LOGO) {
      addObject(
        `<< /Type /XObject /Subtype /Image /Width ${HEADER_LOGO.width} /Height ${HEADER_LOGO.height}` +
          ` /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode` +
          ` /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${HEADER_LOGO.width} >>` +
          ` /Length ${HEADER_LOGO.data.length} >>\nstream\n${HEADER_LOGO.data}\nendstream`,
      );
    }

    for (const page of pages) {
      const contents = objects.length + 2;
      addObject(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents ${contents} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${HEADER_LOGO ? ' /XObject << /Im1 5 0 R >>' : ''} >> >>`,
      );
      addObject(`<< /Length ${encode(page).length} >>\nstream\n${page}\nendstream`);
    }

    // --- Build final PDF bytes -----------------------------------------------
    const header = `%PDF-1.4\n%\xE2\xE3\xCF\xD3\n`;
    const body = objects.join('');
    const xrefOffset = encode(header).length + encode(body).length;

    let xref = `xref\n0 ${objects.length + 1}\n`;
    xref += `0000000000 65535 f \n`;

    let runningOffset = encode(header).length;
    for (const obj of objects) {
      xref += `${String(runningOffset).padStart(10, '0')} 00000 n \n`;
      runningOffset += encode(obj).length;
    }

    const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    const fullPdf = header + body + xref + trailer;

    // Base64 encode for SendGrid attachment
    const bytes = encode(fullPdf);
    // In chunks: one spread of every byte overflows the call stack once the
    // logo image is in the file.
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const base64 = btoa(binary);

    log.info('PDF generated successfully', {
      formType: data.formType,
      fieldCount: data.fields.length,
      sizeBytes: bytes.length,
    });

    return base64;
  } catch (error) {
    log.error('Failed to generate contact PDF:', error);
    throw error;
  }
}

// ── Utility functions ────────────────────────────────────────────────────────

/** The firm's details at the foot of a page. */
function footer(margin: number, pageWidth: number): string {
  const footerY = margin + 20;
  let stream = '';
  // Divider
  stream += `0.898 0.906 0.922 RG\n`;
  stream += `0.5 w\n`;
  stream += `${margin} ${footerY + 15} m ${pageWidth - margin} ${footerY + 15} l S\n`;

  stream += `BT\n`;
  stream += `0.42 0.45 0.50 rg\n`;
  stream += `/F1 8 Tf\n`;
  stream += `${margin} ${footerY} Td\n`;
  stream += `(Navigate Wealth  |  FSP 54606  |  info@navigatewealth.co  |  \\(+27\\) 12-667-2505) Tj\n`;
  stream += `ET\n`;

  stream += `BT\n`;
  stream += `0.42 0.45 0.50 rg\n`;
  stream += `/F1 7 Tf\n`;
  stream += `${margin} ${footerY - 14} Td\n`;
  stream += `(First Floor, Milestone Place Block A, 25 Sovereign Drive, Route 21 Business Park, Pretoria, 0157) Tj\n`;
  stream += `ET\n`;
  return stream;
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-ZA', {
      timeZone: 'Africa/Johannesburg',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

/** The words of a text. One that is longer than a line is cut where the line ends. */
const wordsOf = (text: string, maxChars: number): string[] =>
  text.split(/\s+/).flatMap((word) => word.match(new RegExp(`.{1,${maxChars - 1}}`, 'gu')) ?? []);

function wordWrap(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  const paragraphs = text.split('\n');

  for (const paragraph of paragraphs) {
    if (paragraph.trim() === '') {
      lines.push('');
      continue;
    }

    const words = wordsOf(paragraph, maxChars);
    let currentLine = '';

    for (const word of words) {
      if (currentLine.length + word.length + 1 > maxChars) {
        lines.push(currentLine.trim());
        currentLine = word + ' ';
      } else {
        currentLine += word + ' ';
      }
    }

    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }
  }

  return lines;
}

function wrapValue(value: string, maxChars: number): string[] {
  const lines: string[] = [];
  const words = wordsOf(value, maxChars);
  let currentLine = '';

  for (const word of words) {
    if (currentLine.length + word.length + 1 > maxChars) {
      lines.push(currentLine.trim());
      currentLine = word + ' ';
    } else {
      currentLine += word + ' ';
    }
  }

  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }

  return lines;
}
