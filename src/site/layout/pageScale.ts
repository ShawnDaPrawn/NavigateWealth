/**
 * The website is drawn larger on big monitors with CSS `zoom` (navigator.css,
 * "Big monitors"). This module answers the two questions code has about that.
 */

type WithZoom = { currentCSSZoom?: number };

/**
 * Whether this browser may enlarge the page. `currentCSSZoom` arrived with the
 * standard behaviour, where an element's measured position inside a zoomed page
 * is its position on the screen. Older browsers measure it differently, which
 * would put pop-ups and sliders in the wrong place, so they keep the usual size.
 */
export const CAN_ENLARGE_PAGE =
  typeof Element !== 'undefined' && 'currentCSSZoom' in Element.prototype;

/**
 * How much larger than usual `element` is drawn (1 at the usual size). A
 * distance written in the stylesheet's pixels is multiplied by this before it is
 * compared with a position on the screen.
 */
export function pageScale(element: Element): number {
  return (element as WithZoom).currentCSSZoom ?? 1;
}
