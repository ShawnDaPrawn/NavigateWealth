/**
 * The text in a PDF, page by page, for a linked knowledge source
 * (`kb-link-fetcher.ts`) and for an agent reading a file on its card
 * (`vault-task-files.ts`). A scan has no text and comes back empty.
 *
 * An Edge Function request has about two seconds of CPU, so ask for the pages
 * you need. It throws on a PDF that is damaged or needs a password.
 */
interface PdfTextItem {
  str: string;
  hasEOL?: boolean;
}

export async function pdfText(
  bytes: Uint8Array,
  first = 1,
  last = Infinity,
): Promise<{ text: string; pages: number }> {
  // Same pdfjs build the e-sign field scan already loads in this runtime.
  // deno-lint-ignore no-explicit-any
  const pdfjs: any = await import('npm:pdfjs-dist@4.10.38/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false }).promise;
  const pages: string[] = [];
  for (let n = first; n <= Math.min(last, doc.numPages); n++) {
    const page = await doc.getPage(n);
    const content = (await page.getTextContent()) as { items: PdfTextItem[] };
    pages.push(content.items.map((i) => i.str + (i.hasEOL ? '\n' : ' ')).join(''));
  }
  const text = pages
    .join('\n\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text, pages: doc.numPages };
}
