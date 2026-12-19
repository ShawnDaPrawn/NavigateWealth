/**
 * An uploaded form's pages, to see before downloading: pdf.js draws each page
 * once, wide enough to stay sharp on a phone, keeps it as an image and lets the
 * canvas go, so a long application does not hold every page's pixels at once.
 *
 * Give it a new key for new bytes: it draws the bytes it mounted with.
 */
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

/** An A4 page at 150 dpi: sharp at a phone's 3x and on a desktop. */
const PAGE_WIDTH_PX = 1240;

interface PdfPreviewProps {
  bytes: Uint8Array;
  /** The form's name, for each page's alternative text. */
  title: string;
}

export function PdfPreview({ bytes, title }: PdfPreviewProps) {
  const [pages, setPages] = useState<string[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    // pdf.js takes the buffer it is given over to its worker: give it a copy.
    // An uploaded PDF is a provider's file, not ours: nothing in it is run as
    // code (as on the server's pdf.js; STATUS, GHSA-hq66).
    const task = pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false });

    void (async () => {
      try {
        const pdf = await task.promise;
        if (cancelled) return;
        setTotal(pdf.numPages);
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
          setPages((drawn) => [...drawn, url]);
        }
      } catch (error) {
        if (!cancelled) {
          console.error('[PdfPreview] The PDF could not be drawn:', error);
          setFailed(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      void task.destroy();
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [bytes]);

  if (failed && pages.length === 0) {
    return (
      <div role="status" className="ds-notice attn">
        The pages could not be shown here. Download the PDF to see them.
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[820px] flex-col gap-4">
      {pages.map((url, index) => (
        <img
          key={url}
          src={url}
          alt={`${title}, page ${index + 1}${total ? ` of ${total}` : ''}`}
          className="h-auto w-full bg-white shadow-sm"
        />
      ))}
      {!failed && (total === null || pages.length < total) && (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-nw-text-2">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {total === null ? 'Opening the PDF' : `Drawing page ${pages.length + 1} of ${total}`}
        </div>
      )}
      {failed && pages.length > 0 && (
        <div role="status" className="ds-notice attn">
          The rest of the pages could not be shown here. Download the PDF to see them.
        </div>
      )}
    </div>
  );
}
