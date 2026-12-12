/**
 * The Navigate Wealth compass mark (True North, December 2026), as the
 * site-wide loader draws it.
 *
 * The path data is the pack's icon (brand-source/true-north-2026-12, the same
 * geometry as public/brand-assets/navigate-wealth-icon-*.svg), split so the
 * loader can turn the needle while the ring holds still: two ring arcs and the
 * south needle in ink, the north needle in violet. Colours come from
 * brand-loader.css (`--nwl-m-ink`, `--nwl-m-needle`) so a dark surface can
 * lighten the ring without a second component.
 */

/** The two arcs of the ring, open at north-east and south-west. */
const RING = [
  'M103.010212,39.623714 A46,46 0 0 1 59.191691,109.748007 L59.818861,103.780876 A40,40 0 0 0 97.921924,42.803229 Z',
  'M24.989788,88.376286 A46,46 0 0 1 68.808309,18.251993 L68.181139,24.219124 A40,40 0 0 0 30.078076,85.196771 Z',
];
const SOUTH = 'M31.674925,115.730934 L69.513199,76.878456 L50.008093,64.690313 Z';
const NORTH = 'M96.325075,12.269066 L77.991907,63.309687 L58.486801,51.121544 Z';

/** The icon's ink box in its own units (see navigate-wealth-icon-light.svg). */
const VIEW = { x: 18, y: 12.25, w: 92, h: 103.5 };

export function BrandLoaderMark({ height, className }: { height: number; className?: string }) {
  return (
    <svg
      className={className}
      width={Math.round((height * VIEW.w) / VIEW.h)}
      height={height}
      viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
      aria-hidden="true"
      focusable="false"
    >
      <g className="nwl-ring" style={{ fill: 'var(--nwl-m-ink, #0d1626)' }}>
        {RING.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <g className="nwl-needle">
        <path style={{ fill: 'var(--nwl-m-ink, #0d1626)' }} d={SOUTH} />
        <path style={{ fill: 'var(--nwl-m-needle, #6d28d9)' }} d={NORTH} />
      </g>
    </svg>
  );
}
