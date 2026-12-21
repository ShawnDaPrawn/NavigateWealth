/**
 * usePageZoom — zoom for the signing page, run by both designs through
 * useSigningWorkflow.
 *
 * A page is one box at the PDF page's size times the zoom. Its drawing
 * (sized to the box by CSS) and its fields (placed as percentages of the box)
 * sit inside it, so they cannot part company at any zoom. A page wider than
 * the document area scrolls sideways; nothing squeezes it back to the screen's
 * width. That squeeze was the bug: the box was capped at the screen's width
 * while the drawing kept its zoomed pixel size, so on a phone the fields
 * shrank towards the top-left of a cropped page as the signer zoomed in.
 *
 * Three things the page does here:
 *  - it opens fitted to the screen's width on a phone (and on a desktop window
 *    too narrow for the page), from the PDF's real page width, not an A4 guess;
 *  - zooming keeps the spot in the middle of the view where it was;
 *  - zoom runs from 50% (lower only when fitting a wide page needs it) to 200%.
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

export const ZOOM_MAX = 200;
const ZOOM_MIN = 50;
const ZOOM_STEP = 10;
/** Never fit a page smaller than this, however wide it is. */
const FIT_FLOOR = 25;
/** Below this window width the page opens at the screen's width. */
const NARROW = 768;
/** An A4 page's width in PDF points: the first guess until the PDF says. */
const A4_WIDTH = 595;

/** The zoom the page opens at, before the PDF's own page size is known. */
export function initialZoom(): number {
  if (typeof window === 'undefined') return 100;
  if (window.innerWidth < NARROW) {
    return Math.max(ZOOM_MIN, Math.round(((window.innerWidth - 32) / A4_WIDTH) * 100));
  }
  return 100;
}

interface PageSize {
  width: number;
  height: number;
}

/** Where the middle of the view sat on a page, as a share of that page. */
interface Anchor {
  page: string;
  fx: number;
  fy: number;
  x: number;
  y: number;
}

/** The middle of the view and the page there, as shares of that page's box. */
function captureAnchor(root: HTMLElement): Anchor | null {
  const box = root.getBoundingClientRect();
  const x = (Math.max(box.left, 0) + Math.min(box.right, window.innerWidth)) / 2;
  const y = (Math.max(box.top, 0) + Math.min(box.bottom, window.innerHeight)) / 2;
  let page: HTMLElement | null = null;
  let distance = Infinity;
  for (const candidate of root.querySelectorAll<HTMLElement>('[data-page-number]')) {
    const r = candidate.getBoundingClientRect();
    const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    if (d < distance) {
      page = candidate;
      distance = d;
    }
  }
  const r = page?.getBoundingClientRect();
  if (!page?.dataset.pageNumber || !r?.width || !r.height) return null;
  return {
    page: page.dataset.pageNumber,
    fx: (x - r.left) / r.width,
    fy: (y - r.top) / r.height,
    x,
    y,
  };
}

/** The element that scrolls the pages up and down: the area itself, or the window. */
function scrollsItself(root: HTMLElement) {
  return (
    root.scrollHeight > root.clientHeight + 1 &&
    /(auto|scroll)/.test(getComputedStyle(root).overflowY)
  );
}

export function usePageZoom(
  zoom: number,
  setZoom: (zoom: number) => void,
  pageDims: readonly PageSize[],
) {
  const docEl = useRef<HTMLElement | null>(null);
  const [zoomMin, setZoomMin] = useState(ZOOM_MIN);
  const fitted = useRef(false);
  const anchor = useRef<Anchor | null>(null);

  /** The document area: the element that holds the pages and scrolls sideways. */
  const docRef = useCallback((el: HTMLElement | null) => {
    docEl.current = el;
  }, []);

  // Once the PDF's page sizes are known, fit the widest page to the area's
  // width where the screen is narrow or the page would not fit at 100%.
  useLayoutEffect(() => {
    const root = docEl.current;
    if (fitted.current || !root || !pageDims.length) return;
    fitted.current = true;
    const widest = Math.max(...pageDims.map((d) => d.width));
    const style = getComputedStyle(root);
    const room =
      root.clientWidth -
      parseFloat(style.paddingLeft || '0') -
      parseFloat(style.paddingRight || '0');
    if (!(room > 0) || !(widest > 0)) return;
    const fit = Math.max(FIT_FLOOR, Math.min(ZOOM_MAX, Math.floor((room / widest) * 100)));
    if (window.innerWidth >= NARROW && fit >= 100) return;
    setZoomMin(Math.min(ZOOM_MIN, fit));
    setZoom(fit);
  }, [pageDims, setZoom]);

  // After a zoom, scroll so the spot that was in the middle of the view is
  // there again. Pages are laid out at their new size by now: nothing
  // animates their width.
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    const root = docEl.current;
    if (!a || !root) return;
    const page = root.querySelector<HTMLElement>(`[data-page-number="${a.page}"]`);
    if (!page) return;
    const r = page.getBoundingClientRect();
    const dx = r.left + a.fx * r.width - a.x;
    const dy = r.top + a.fy * r.height - a.y;
    if (scrollsItself(root)) {
      root.scrollTo({ left: root.scrollLeft + dx, top: root.scrollTop + dy, behavior: 'instant' });
    } else {
      root.scrollTo({ left: root.scrollLeft + dx, behavior: 'instant' });
      window.scrollBy({ top: dy, behavior: 'instant' });
    }
  }, [zoom]);

  const zoomBy = (step: number) => {
    const next = Math.min(ZOOM_MAX, Math.max(zoomMin, zoom + step));
    if (next === zoom) return;
    anchor.current = docEl.current ? captureAnchor(docEl.current) : null;
    setZoom(next);
  };

  return {
    docRef,
    zoomMin,
    zoomMax: ZOOM_MAX,
    handleZoomIn: () => zoomBy(ZOOM_STEP),
    handleZoomOut: () => zoomBy(-ZOOM_STEP),
  };
}
