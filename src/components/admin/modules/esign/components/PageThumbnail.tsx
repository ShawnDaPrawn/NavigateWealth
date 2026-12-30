import { useEffect, useRef } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

const LONGEST_SIDE = 320;

interface Props {
  pdf: PDFDocumentProxy;
  sourcePage: number;
  /** Clockwise, on top of the way the page already stands in the file. */
  rotation: number;
  label: string;
}

/** One page as a small picture, turned the way it will be sent. */
export function PageThumbnail({ pdf, sourcePage, rotation, label }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    let render: RenderTask | undefined;
    async function paint() {
      const page = await pdf.getPage(sourcePage);
      const canvas = ref.current;
      const context = canvas?.getContext('2d');
      if (cancelled || !canvas || !context) return;
      const turned = page.rotate + rotation;
      const { width, height } = page.getViewport({ scale: 1, rotation: turned });
      const scale = LONGEST_SIDE / Math.max(width, height);
      const viewport = page.getViewport({ scale, rotation: turned });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      render = page.render({ canvas, canvasContext: context, viewport });
      await render.promise;
    }
    void paint().catch(() => {
      // A page that cannot be drawn leaves its card empty; it can still be
      // moved, turned and removed. PDF.js errors may hold the signed address
      // of the document, so they are neither shown nor logged.
    });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [pdf, sourcePage, rotation]);

  return <canvas ref={ref} role="img" aria-label={label} className="max-h-full max-w-full" />;
}
