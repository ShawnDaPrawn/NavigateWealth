import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type RenderTask,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
interface PageDim {
  pageNumber: number;
  width: number;
  height: number;
}

/** The document owns its worker. Each zoom level owns its own observer and paint jobs. */
export function useSigningPdf(documentUrl: string, zoom: number) {
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const canvasRefs = useRef(new Map<number, HTMLCanvasElement>());
  const placeholderRefs = useRef(new Map<number, HTMLDivElement>());
  const pageObserverRef = useRef<IntersectionObserver | null>(null);
  const [renderedPages, setRenderedPages] = useState(new Set<number>());
  const [pdfLoading, setPdfLoading] = useState(!!documentUrl);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retryPdf = () => setAttempt((n) => n + 1);
  const [pageDims, setPageDims] = useState<PageDim[]>([]);

  useEffect(() => {
    setPageDims([]);
    setPdfError(null);
    setPdfLoading(!!documentUrl);
    if (!documentUrl) return;

    let cancelled = false;
    let loadingTask: ReturnType<typeof getDocument> | undefined;
    async function load() {
      try {
        loadingTask = getDocument({
          url: documentUrl,
          withCredentials: false,
          standardFontDataUrl: '/pdfjs/standard_fonts/',
        });
        const pdf = await loadingTask.promise;
        if (cancelled) return;
        const dims: PageDim[] = [];
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
          const page = await pdf.getPage(pageNumber);
          if (cancelled) return;
          const { width, height } = page.getViewport({ scale: 1 });
          dims.push({ pageNumber, width, height });
        }
        pdfDocRef.current = pdf;
        setPageDims(dims);
      } catch (error) {
        if (!cancelled) {
          setPdfError(error instanceof Error ? error.message : 'Failed to load PDF document.');
        }
      } finally {
        if (!cancelled) setPdfLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
      pdfDocRef.current = null;
      // Also cancel a download that has not yet produced a document.
      if (loadingTask) void Promise.resolve(loadingTask.destroy()).catch(() => undefined);
    };
  }, [documentUrl, attempt]);

  useEffect(() => {
    setRenderedPages(new Set());
    const pdf = pdfDocRef.current;
    if (!pdf || !pageDims.length) return;

    let disposed = false;
    const jobs = new Map<number, RenderTask>();
    // Refs may be reattached when an unrelated field changes. Paint a canvas
    // once for this zoom, even if it leaves and re-enters the observer.
    const scheduled = new Map<number, HTMLCanvasElement>();
    async function renderPage(pageNumber: number, doc: PDFDocumentProxy) {
      const canvas = canvasRefs.current.get(pageNumber);
      if (!canvas || scheduled.get(pageNumber) === canvas) return;
      scheduled.set(pageNumber, canvas);
      const current = () =>
        !disposed &&
        canvasRefs.current.get(pageNumber) === canvas &&
        scheduled.get(pageNumber) === canvas;
      try {
        const page = await doc.getPage(pageNumber);
        if (!current()) return;
        const viewport = page.getViewport({ scale: zoom / 100 });
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const task = page.render({ canvas, canvasContext: ctx, viewport });
        jobs.set(pageNumber, task);
        await task.promise;
        if (current()) setRenderedPages((prev) => new Set(prev).add(pageNumber));
      } catch {
        if (current()) setPdfError('Could not display the document. Please try again.');
      } finally {
        if (current()) jobs.delete(pageNumber);
      }
    }

    // A new observer gets an initial entry for each already-visible page.
    const observer = new IntersectionObserver(
      (entries) => {
        if (disposed) return;
        for (const entry of entries) {
          const pageNumber = Number((entry.target as HTMLElement).dataset.pageNumber);
          if (entry.isIntersecting && Number.isFinite(pageNumber)) void renderPage(pageNumber, pdf);
        }
      },
      { rootMargin: '300px 0px' },
    );
    pageObserverRef.current = observer;
    for (const el of placeholderRefs.current.values()) observer.observe(el);
    return () => {
      disposed = true;
      observer.disconnect();
      pageObserverRef.current = null;
      for (const job of jobs.values()) job.cancel();
    };
  }, [pageDims, zoom]);

  const setCanvasRef = useCallback(
    (pageNumber: number) => (el: HTMLCanvasElement | null) => {
      if (el) {
        canvasRefs.current.set(pageNumber, el);
      } else {
        canvasRefs.current.delete(pageNumber);
      }
    },
    [],
  );

  /**
   * P7.6 — attach an observed placeholder for a page. The placeholder
   * element lives in the DOM with the correct width/height derived
   * from the pre-computed dims so scroll position is preserved when
   * the canvas bitmap is eventually painted in.
   */
  const setPlaceholderRef = useCallback(
    (pageNumber: number) => (el: HTMLDivElement | null) => {
      const observer = pageObserverRef.current;
      if (el) {
        placeholderRefs.current.set(pageNumber, el);
        if (observer) observer.observe(el);
      } else {
        const prev = placeholderRefs.current.get(pageNumber);
        if (prev && observer) observer.unobserve(prev);
        placeholderRefs.current.delete(pageNumber);
      }
    },
    [],
  );

  return {
    pageDims,
    renderedPages,
    pdfLoading,
    pdfError,
    retryPdf,
    setCanvasRef,
    setPlaceholderRef,
  };
}
