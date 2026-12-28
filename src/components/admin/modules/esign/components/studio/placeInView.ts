/**
 * A field pressed in the palette, placed on the page the sender is looking at;
 * and a field pressed in the list of placed fields, brought into view.
 */
import type { EsignField } from '../../types';
import { defaultDimensionsFor, spotInView } from '../placementMath';

/** One page as the document has it, in PDF points. */
export interface PageSize {
  pageNumber: number;
  width: number;
  height: number;
}

export function placeInView(
  field: Partial<EsignField>,
  canvas: Element | null,
  placed: EsignField[],
): Partial<EsignField> {
  const size = defaultDimensionsFor(field.type ?? 'signature');
  if (!canvas) return { ...field, ...size };
  const pages = Array.from(canvas.querySelectorAll<HTMLElement>('.page-container'), (page) => ({
    rect: page.getBoundingClientRect(),
    // The page has its real size in CSS and is zoomed by a transform.
    widthPts: page.offsetWidth || 595,
    heightPts: page.offsetHeight || 842,
  }));
  return { ...field, ...size, ...spotInView(canvas.getBoundingClientRect(), pages, size, placed) };
}

/**
 * Scroll to a field on its page. A field of another document appears once that
 * document has been read, so this looks again for a few seconds.
 */
export function scrollToField(canvas: Element | null, fieldId: string, looks = 20) {
  if (!canvas?.isConnected) return;
  const drawn = Array.from(canvas.querySelectorAll<HTMLElement>('[data-field-overlay]')).find(
    (overlay) => overlay.dataset.fieldOverlay === fieldId,
  );
  if (drawn) drawn.scrollIntoView({ block: 'center', inline: 'nearest' });
  else if (looks > 0) setTimeout(() => scrollToField(canvas, fieldId, looks - 1), 150);
}
