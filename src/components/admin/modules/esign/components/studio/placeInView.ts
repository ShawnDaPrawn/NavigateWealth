/**
 * A field pressed in the palette, placed on the page the sender is looking at.
 */
import type { EsignField } from '../../types';
import { defaultDimensionsFor, spotInView } from '../placementMath';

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
