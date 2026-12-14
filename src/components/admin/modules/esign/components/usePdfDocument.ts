import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type PDFDocumentLoadingTask,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Keep the worker and standard fonts on the application's origin.
GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PageInfo {
  pageNumber: number;
  width: number;
  height: number;
}

interface LoadedDocument {
  pdf: PDFDocumentProxy;
  pages: PageInfo[];
}

// The viewer is keyed by document URL. Each attempt owns its loading task,
// including when the user switches documents before the first page arrives.
export function usePdfDocument(
  documentUrl: string,
  onPageCount?: (count: number) => void,
  onPageSizes?: (sizes: PageInfo[]) => void,
) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<LoadedDocument>();
  const [error, setError] = useState(false);
  const fail = useCallback(() => {
    setLoaded(undefined);
    setError(true);
  }, []);
  const callbacks = useRef({ onPageCount, onPageSizes });
  useEffect(() => {
    callbacks.current = { onPageCount, onPageSizes };
  }, [onPageCount, onPageSizes]);

  useEffect(() => {
    let cancelled = false;
    let task: PDFDocumentLoadingTask | undefined;
    async function load() {
      task = getDocument({
        url: documentUrl,
        withCredentials: false,
        standardFontDataUrl: '/pdfjs/standard_fonts/',
      });
      const pdf = await task.promise;
      const pages: PageInfo[] = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        if (cancelled) return;
        const page = await pdf.getPage(pageNumber);
        const { width, height } = page.getViewport({ scale: 1 });
        pages.push({ pageNumber, width, height });
      }
      if (cancelled) return;
      setLoaded({ pdf, pages });
      callbacks.current.onPageCount?.(pages.length);
      callbacks.current.onPageSizes?.(pages);
    }
    void load().catch(() => {
      // PDF.js errors may include signed document URLs. Don't display or log them.
      if (!cancelled) fail();
    });
    return () => {
      cancelled = true;
      void task?.destroy().catch(() => {
        // The worker may already have terminated after a failed request.
      });
    };
  }, [documentUrl, attempt, fail]);

  function retry() {
    setLoaded(undefined);
    setError(false);
    setAttempt((previous) => previous + 1);
  }

  return { loaded, error, retry, fail };
}
