/**
 * Read the text out of a document an admin uploads as adviser reference
 * material (a handbook PDF, a text or Markdown file, a saved web page).
 *
 * Done in the browser on purpose: a 600-page handbook is far more pdf.js work
 * than one Edge Function request's two seconds of CPU allow, and the admin's
 * machine has plenty. The server only ever receives the text.
 */

import { fileText } from '../../../../shared/formatting/fileText';
import { KB_MAX_LONG_CONTENT_CHARS } from './constants';

export const REFERENCE_FILE_ACCEPT =
  '.pdf,.txt,.md,.markdown,.html,.htm,application/pdf,text/plain,text/markdown,text/html';

export interface ExtractedDocument {
  text: string;
  /** PDF page count; null for text files. */
  pages: number | null;
}

export class DocumentReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentReadError';
  }
}

interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
}

/** Tidy extracted text: collapse runs of spaces, keep paragraph breaks. */
export function normaliseExtractedText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Visible text of an HTML document, using the browser's own parser. */
function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,nav,header,footer').forEach((n) => n.remove());
  doc.querySelectorAll('td,th').forEach((cell) => cell.append(' | '));
  doc.querySelectorAll('tr,p,div,li,h1,h2,h3,h4,h5,h6,br').forEach((n) => n.append('\n'));
  return doc.body?.textContent ?? '';
}

async function pdfToText(file: File, onProgress?: (page: number, pages: number) => void) {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    pages.push(
      (content.items as PdfTextItem[]).map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : ' ')).join(''),
    );
    page.cleanup();
    onProgress?.(n, doc.numPages);
  }
  const numPages = doc.numPages;
  await doc.destroy();
  return { text: pages.join('\n\n'), pages: numPages };
}

/**
 * Extract the text of an uploaded document. Throws DocumentReadError with a
 * message fit for the admin.
 */
export async function extractDocumentText(
  file: File,
  onProgress?: (page: number, pages: number) => void,
): Promise<ExtractedDocument> {
  const name = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || name.endsWith('.pdf');
  let text: string;
  let pages: number | null = null;

  if (isPdf) {
    try {
      ({ text, pages } = await pdfToText(file, onProgress));
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      throw new DocumentReadError(
        /password/i.test(message)
          ? 'That PDF is password-protected. Save an unprotected copy and upload that.'
          : 'That PDF could not be read.',
      );
    }
  } else if (/\.(html?)$/.test(name) || file.type === 'text/html') {
    text = htmlToText(await fileText(file));
  } else if (/\.(txt|md|markdown)$/.test(name) || file.type.startsWith('text/')) {
    text = await fileText(file);
  } else {
    throw new DocumentReadError('Upload a PDF, a text or Markdown file, or a saved web page.');
  }

  text = normaliseExtractedText(text);
  if (text.length < 50) {
    throw new DocumentReadError(
      isPdf
        ? 'No text found in that PDF. It may be scanned images — it needs a version with selectable text.'
        : 'That file has no text in it.',
    );
  }
  return { text, pages };
}

/**
 * Split text that is longer than one entry can hold into parts, breaking at a
 * paragraph where possible so no passage is cut mid-sentence.
 */
export function splitIntoParts(text: string, maxChars = KB_MAX_LONG_CONTENT_CHARS): string[] {
  if (text.length <= maxChars) return [text];
  const parts: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxChars, text.length);
    if (end < text.length) {
      const para = text.lastIndexOf('\n\n', end);
      if (para > start + maxChars * 0.5) end = para;
      else {
        const sentence = text.lastIndexOf('. ', end);
        if (sentence > start + maxChars * 0.5) end = sentence + 1;
      }
    }
    parts.push(text.slice(start, end).trim());
    start = end;
  }
  return parts.filter(Boolean);
}
