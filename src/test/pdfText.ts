import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const pdfjsRoot = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));

interface PdfText {
  text: string;
  /** Where it starts and ends, in points from the left edge of the page. */
  from: number;
  to: number;
  /** The line it stands on, in points from the bottom edge. */
  base: number;
}

/** Every text of the final PDF as it was drawn, page by page. */
export async function readPdfTexts(data: ArrayBuffer): Promise<PdfText[][]> {
  const task = getDocument({
    data: new Uint8Array(data),
    isEvalSupported: false,
    standardFontDataUrl: `${pdfjsRoot}/standard_fonts/`,
  });
  try {
    const pdf = await task.promise;
    const pages: PdfText[][] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const { items } = await page.getTextContent();
      pages.push(
        items.flatMap((item) =>
          'str' in item
            ? [
                {
                  ...{ text: item.str, base: item.transform[5] },
                  ...{ from: item.transform[4], to: item.transform[4] + item.width },
                },
              ]
            : [],
        ),
      );
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/** Read the final PDF in page order, ignoring whitespace introduced by text positioning. */
export async function readPdfPages(data: ArrayBuffer) {
  return (await readPdfTexts(data)).map((page) =>
    page
      .map(({ text }) => text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}
