/**
 * The geometry of the Navigate Wealth compass mark (True North, December 2026).
 *
 * The path data is the pack's icon (brand-source/true-north-2026-12, the same
 * geometry as public/brand-assets/navigate-wealth-icon-*.svg), kept in parts so
 * the loader can build the ring and the needle separately. It lives apart from
 * brand-loader-mark.tsx because a file that exports a component exports
 * nothing else (react-refresh).
 */

/** The two arcs of the ring, open at north-east and south-west. */
export const MARK_RING = [
  'M103.010212,39.623714 A46,46 0 0 1 59.191691,109.748007 L59.818861,103.780876 A40,40 0 0 0 97.921924,42.803229 Z',
  'M24.989788,88.376286 A46,46 0 0 1 68.808309,18.251993 L68.181139,24.219124 A40,40 0 0 0 30.078076,85.196771 Z',
];
export const MARK_SOUTH = 'M31.674925,115.730934 L69.513199,76.878456 L50.008093,64.690313 Z';
export const MARK_NORTH = 'M96.325075,12.269066 L77.991907,63.309687 L58.486801,51.121544 Z';

/**
 * The icon's ink box in its own units (see navigate-wealth-icon-light.svg).
 * The ring's centre, (64, 64), is the centre of this box.
 */
export const MARK_VIEW = { x: 18, y: 12.25, w: 92, h: 103.5 };

/** The width the mark draws at for a given height, in whole pixels. */
export function markWidth(height: number): number {
  return Math.round((height * MARK_VIEW.w) / MARK_VIEW.h);
}
