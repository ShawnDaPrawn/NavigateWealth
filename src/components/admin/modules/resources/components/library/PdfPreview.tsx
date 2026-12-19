/**
 * An uploaded form's pages, to see before downloading: pdf.js draws each page
 * once, wide enough to stay sharp on a phone, keeps it as an image and lets the
 * canvas go, so a long application does not hold every page's pixels at once.
 *
 * New bytes (a filled copy fetched again) start a new drawing: what was drawn
 * from the old bytes is let go and never shown beside the new pages.
 *
 * As `sheets`, each page is an A4 sheet (`.nw-pdf-sheet`, styled by the form
 * stack in FormPages) that prints as a page of its own, after the forms built
 * here in the same download.
 */
import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

/** An A4 page at 150 dpi: sharp at a phone's 3x and on a desktop. */
const PAGE_WIDTH_PX = 1240;

/** Whether every page is drawn: a download waits for 'drawn'. */
export type DrawState = 'drawing' | 'drawn' | 'failed';

interface PdfPreviewProps {
  bytes: Uint8Array;
  /** The form's name, for each page's alternative text. */
  title: string;
  /** Each page as a printed sheet, for a download of several forms. */
  sheets?: boolean;
  onStateChange?: (state: DrawState) => void;
}

/** What has been drawn, and from which bytes. */
interface Drawing {
  source: Uint8Array;
  pages: string[];
  total: number | null;
  failed: boolean;
}

const nothingDrawn = (source: Uint8Array): Drawing => ({
  source,
  pages: [],
  total: null,
  failed: false,
});

export function PdfPreview({ bytes, title, sheets = false, onStateChange }: PdfPreviewProps) {
  const [drawing, setDrawing] = useState<Drawing>(() => nothingDrawn(bytes));
  // Until the new bytes' first page is drawn, the old drawing is not theirs.
  const { pages, total, failed } = drawing.source === bytes ? drawing : nothingDrawn(bytes);
  const state: DrawState = failed
    ? 'failed'
    : total !== null && pages.length === total
      ? 'drawn'
      : 'drawing';

  const reportTo = useRef(onStateChange);
  reportTo.current = onStateChange;
  useEffect(() => {
    reportTo.current?.(state);
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    const draw = (change: (current: Drawing) => Partial<Drawing>) =>
      setDrawing((previous) => {
        const current = previous.source === bytes ? previous : nothingDrawn(bytes);
        return { ...current, ...change(current) };
      });
    // pdf.js takes the buffer it is given over to its worker: give it a copy.
    // An uploaded PDF is a provider's file, not ours: nothing in it is run as
    // code (as on the server's pdf.js; STATUS, GHSA-hq66).
    const task = pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false });

    void (async () => {
      try {
        const pdf = await task.promise;
        if (cancelled) return;
        draw(() => ({ total: pdf.numPages }));
        for (let number = 1; number <= pdf.numPages; number += 1) {
          const page = await pdf.getPage(number);
          const viewport = page.getViewport({
            scale: PAGE_WIDTH_PX / page.getViewport({ scale: 1 }).width,
          });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          const context = canvas.getContext('2d');
          if (!context) throw new Error('This browser cannot draw the PDF');
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();
          if (!blob) throw new Error('The page could not be drawn');
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          draw((current) => ({ pages: [...current.pages, url] }));
        }
      } catch (error) {
        if (!cancelled) {
          console.error('[PdfPreview] The PDF could not be drawn:', error);
          draw(() => ({ failed: true }));
        }
      }
    })();

    return () => {
      cancelled = true;
      void task.destroy();
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [bytes]);

  const alt = (index: number) => `${title}, page ${index + 1}${total ? ` of ${total}` : ''}`;

  if (failed && pages.length === 0) {
    return (
      <div role="status" className="ds-notice attn">
        {sheets
          ? `The pages of ${title} could not be drawn, so the forms cannot download together. Open it on its own page to download it.`
          : 'The pages could not be shown here. Download the PDF to see them.'}
      </div>
    );
  }

  return (
    <div className={sheets ? 'nw-pdf-sheets' : 'mx-auto flex w-full max-w-[820px] flex-col gap-4'}>
      {pages.map((url, index) =>
        sheets ? (
          <div key={url} className="nw-pdf-sheet">
            <img src={url} alt={alt(index)} />
          </div>
        ) : (
          <img key={url} src={url} alt={alt(index)} className="h-auto w-full bg-white shadow-sm" />
        ),
      )}
      {!failed && (total === null || pages.length < total) && (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-nw-text-2">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {total === null ? 'Opening the PDF' : `Drawing page ${pages.length + 1} of ${total}`}
        </div>
      )}
      {failed && pages.length > 0 && (
        <div role="status" className="ds-notice attn">
          {sheets
            ? `The rest of the pages of ${title} could not be drawn, so the forms cannot download together. Open it on its own page to download it.`
            : 'The rest of the pages could not be shown here. Download the PDF to see them.'}
        </div>
      )}
    </div>
  );
}
