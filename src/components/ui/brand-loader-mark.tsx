/**
 * The Navigate Wealth compass mark (True North, December 2026).
 *
 * The path data is in brand-loader-geometry.ts, kept in parts: two ring arcs
 * and the south needle in ink, the north needle in violet. The
 * status screens draw it whole and still. The loader draws only the needle
 * from here and builds the ring itself, from MARK_RING, so the ring can carry
 * the motion (see brand-loader.tsx). Colours come from brand-loader.css
 * (`--nwl-m-ink`, `--nwl-m-needle`) so a dark surface can lighten the ring
 * without a second component.
 */
import { MARK_NORTH, MARK_RING, MARK_SOUTH, MARK_VIEW, markWidth } from './brand-loader-geometry';

interface BrandLoaderMarkProps {
  height: number;
  className?: string;
  /** Leave the ring out. The loader draws its own, in the same box. */
  needleOnly?: boolean;
}

export function BrandLoaderMark({ height, className, needleOnly = false }: BrandLoaderMarkProps) {
  return (
    <svg
      className={className}
      width={markWidth(height)}
      height={height}
      viewBox={`${MARK_VIEW.x} ${MARK_VIEW.y} ${MARK_VIEW.w} ${MARK_VIEW.h}`}
      aria-hidden="true"
      focusable="false"
    >
      {needleOnly ? null : (
        <g style={{ fill: 'var(--nwl-m-ink, #0d1626)' }}>
          {MARK_RING.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      )}
      <path style={{ fill: 'var(--nwl-m-ink, #0d1626)' }} d={MARK_SOUTH} />
      <path style={{ fill: 'var(--nwl-m-needle, #6d28d9)' }} d={MARK_NORTH} />
    </svg>
  );
}
