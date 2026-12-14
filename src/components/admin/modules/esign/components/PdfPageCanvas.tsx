import { useEffect, useRef } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { PageInfo } from './usePdfDocument';

interface Props {
  pdf: PDFDocumentProxy;
  info: PageInfo;
  scale: number;
  onFailure: () => void;
}

/** Keep CSS in PDF points. The parent scales the page and fields together,
 * while only the bitmap resolution changes here. Scaling both shrinks the
 * rendered document twice and puts fields in the wrong place. */
export function PdfPageCanvas({ pdf, info, scale, onFailure }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    let render: RenderTask | undefined;
    async function paint() {
      const page = await pdf.getPage(info.pageNumber);
      const canvas = ref.current;
      if (cancelled || !canvas) return;
      const viewport = page.getViewport({ scale });
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      const context = canvas.getContext('2d');
      if (!context) return onFailure();
      render = page.render({
        canvas,
        canvasContext: context,
        viewport,
        transform: [dpr, 0, 0, dpr, 0, 0],
      });
      await render.promise;
    }

    // Let rapid zoom steps settle while the previous bitmap stays visible.
    const timer = window.setTimeout(() => {
      void paint().catch(() => {
        if (!cancelled) onFailure();
      });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      render?.cancel();
    };
  }, [pdf, info, scale, onFailure]);

  return (
    <canvas
      ref={ref}
      className="absolute inset-0"
      style={{ width: info.width, height: info.height }}
    />
  );
}
