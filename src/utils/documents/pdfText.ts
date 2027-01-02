/**
 * The text of a PDF, read in the browser with pdf.js.
 *
 * In the browser on purpose: a long document is far more work than one Edge
 * Function request's two seconds of CPU allow. The server only receives text.
 */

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

export async function pdfToText(file: File, onProgress?: (page: number, pages: number) => void) {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  // Somebody else's file: nothing in it is run as code (STATUS, GHSA-hq66).
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
  }).promise;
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
