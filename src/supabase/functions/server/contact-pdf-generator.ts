/**
 * Contact Details PDF Generator
 *
 * Produces a base64-encoded PDF attachment using Navigate Wealth
 * branding that matches the BasePdfLayout visual language.
 *
 * Uses raw PDF 1.4 primitives — no external libraries required.
 * The output is suitable for SendGrid attachment (`content` field).
 */

import { quotePages, quoteTitleLines, QUOTE_VALUE_OFFSET } from './quote-verticals/pdf-layout.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { BRAND_LOGO_ON_INK_PNG } from '../../../shared/brand/brandLogoPng.ts';

const log = createModuleLogger('contact-pdf');

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Escape special PDF text characters */
function pdfEscape(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/\r/g, '');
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

    let stream = '';

    // Background
    stream += `1 1 1 rg\n`;
    stream += `0 0 ${pageWidth} ${pageHeight} re f\n`;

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
    const titleLines =
      data.formType === 'quote' ? quoteTitleLines(data.title, contentWidth) : [data.title];
    for (const line of titleLines) {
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

    const previousPages: string[] = [];
    if (data.formType === 'quote') {
      const heading = stream;
      const pages = quotePages(data.fields, y - (margin + 150), contentWidth);
      for (const [index, page] of pages.entries()) {
        const box = `${margin} ${y - page.height + 5} ${contentWidth} ${page.height + 10} re`;
        stream = heading + `0.976 0.98 0.984 rg\n${box} f\n0.898 0.906 0.922 RG\n0.5 w\n${box} S\n`;
        if (pages.length > 1)
          stream += `BT 0.42 0.45 0.50 rg /F1 9 Tf ${pageWidth - margin - 70} ${y + 28} Td (Page ${index + 1} of ${pages.length}) Tj ET\n`;
        for (const { label, value, offset } of page.lines) {
          if (label)
            stream += `BT\n0.42 0.45 0.50 rg\n/F2 10 Tf\n${margin + 10} ${y - offset} Td\n(${pdfEscape(label)}) Tj\nET\n`;
          if (value)
            stream += `BT\n0.067 0.094 0.153 rg\n/F1 10 Tf\n${margin + QUOTE_VALUE_OFFSET} ${y - offset} Td\n(${pdfEscape(value)}) Tj\nET\n`;
        }
        if (index < pages.length - 1) previousPages.push(stream);
        else y -= page.height;
      }
    } else {
      // Detail rows
      const rowHeight = 28;
      const labelX = margin + 10;
      const valueX = margin + 160;

      // Background box for details — calculate height with word-wrapping
      const maxValueChars = 50;
      let totalDetailRows = 0;
      const fieldWrapped: { label: string; lines: string[] }[] = [];
      for (const field of data.fields) {
        const lines = wrapValue(field.value, maxValueChars);
        fieldWrapped.push({ label: field.label, lines });
        totalDetailRows += Math.max(lines.length, 1);
      }

      const detailsHeight = totalDetailRows * rowHeight + 10;

      // Clamp to available space to prevent overflow off page
      const availableSpace = y - (margin + 140); // leave room for message/banner/footer
      const clampedHeight = Math.min(detailsHeight, availableSpace);

      stream += `0.976 0.98 0.984 rg\n`; // #f9fafb
      stream += `${margin} ${y - clampedHeight + 15} ${contentWidth} ${clampedHeight} re f\n`;
      // Border
      stream += `0.898 0.906 0.922 RG\n`;
      stream += `0.5 w\n`;
      stream += `${margin} ${y - clampedHeight + 15} ${contentWidth} ${clampedHeight} re S\n`;

      for (const field of fieldWrapped) {
        // Check if we've run out of space
        if (y < margin + 140) break;

        stream += `BT\n`;
        stream += `0.42 0.45 0.50 rg\n`; // muted for label
        stream += `/F2 10 Tf\n`;
        stream += `${labelX} ${y} Td\n`;
        stream += `(${pdfEscape(field.label)}:) Tj\n`;
        stream += `ET\n`;

        // Render each wrapped line of the value
        for (let i = 0; i < field.lines.length; i++) {
          stream += `BT\n`;
          stream += `0.067 0.094 0.153 rg\n`; // dark for value
          stream += `/F1 10 Tf\n`;
          stream += `${valueX} ${y} Td\n`;
          stream += `(${pdfEscape(field.lines[i])}) Tj\n`;
          stream += `ET\n`;
          if (i < field.lines.length - 1) y -= 14; // tighter line spacing for wraps
        }

        y -= rowHeight;
      }
    }

    y -= 15;

    // ── Message section (if present) ─────────────────────────────────────────
    if (data.message && data.message.trim()) {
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

    y -= bannerHeight + 20;

    // ── Footer ───────────────────────────────────────────────────────────────
    const footerStart = stream.length;
    const footerY = margin + 20;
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

    // --- Assemble PDF objects ------------------------------------------------
    const objects: string[] = [];
    const offsets: number[] = [];
    let currentOffset = 0;

    function addObject(content: string): number {
      const objNum = objects.length + 1;
      const obj = `${objNum} 0 obj\n${content}\nendobj\n`;
      offsets.push(currentOffset);
      currentOffset += encode(obj).length;
      objects.push(obj);
      return objNum;
    }

    // Object 1: Catalog
    addObject(`<< /Type /Catalog /Pages 2 0 R >>`);

    // Each page is followed by its content object. All pages share fonts and logo.
    const streams = [...previousPages.map((page) => page + stream.slice(footerStart)), stream];
    const firstFont = 3 + 2 * streams.length;
    const kids = streams.map((_, i) => `${3 + i * 2} 0 R`).join(' ');
    addObject(`<< /Type /Pages /Kids [${kids}] /Count ${streams.length} >>`);
    const logo = HEADER_LOGO ? ` /XObject << /Im1 ${firstFont + 2} 0 R >>` : '';
    for (const page of streams) {
      const contents = objects.length + 2;
      addObject(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents ${contents} 0 R /Resources << /Font << /F1 ${firstFont} 0 R /F2 ${firstFont + 1} 0 R >>${logo} >> >>`,
      );
      addObject(`<< /Length ${encode(page).length} >>\nstream\n${page}\nendstream`);
    }

    // Font (Helvetica)
    addObject(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`);

    // Font (Helvetica-Bold)
    addObject(
      `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`,
    );

    // Shared header logo
    if (HEADER_LOGO) {
      addObject(
        `<< /Type /XObject /Subtype /Image /Width ${HEADER_LOGO.width} /Height ${HEADER_LOGO.height}` +
          ` /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode` +
          ` /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${HEADER_LOGO.width} >>` +
          ` /Length ${HEADER_LOGO.data.length} >>\nstream\n${HEADER_LOGO.data}\nendstream`,
      );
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

function wordWrap(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  const paragraphs = text.split('\n');

  for (const paragraph of paragraphs) {
    if (paragraph.trim() === '') {
      lines.push('');
      continue;
    }

    const words = paragraph.split(/\s+/);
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
  const words = value.split(/\s+/);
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
