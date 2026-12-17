/**
 * The site-wide loader, in the Navigator design.
 *
 * One object: the Navigate Wealth compass mark. The needle holds still and a
 * stroke of ink travels round the ring. Under it, at most one line of words.
 *
 * - BrandPageLoader     full screen, on paper; route changes and first load
 * - BrandSectionLoader  inside a page that is already open
 * - BrandLoaderPanel    the bare mark and words, for overlays and custom layouts
 * - BrandInlineLoader   a small ring beside a label, for rows and status lines
 *
 * Behaviour worth knowing before changing it:
 * - Nothing appears for the first 250 ms (CSS animation-delay), so a fast route
 *   change never flashes a loader.
 * - With no title the loader shows no words at all. Screen readers still hear
 *   "Loading".
 * - After 8 s SLOW_MESSAGE appears under the mark, so a slow connection does
 *   not look like a frozen site.
 * - All motion is CSS transforms; see the note at the top of brand-loader.css.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { cn } from './utils';
import { MARK_RING, MARK_VIEW, markWidth } from './brand-loader-geometry';
import { BrandLoaderMark } from './brand-loader-mark';
import './brand-loader.css';

interface BrandLoaderPanelProps {
  /** What is loading, in a few words: "Loading your profile". Leave it out for a route change. */
  title?: string;
  compact?: boolean;
  className?: string;
}

interface BrandPageLoaderProps extends BrandLoaderPanelProps {
  containerClassName?: string;
}

interface BrandSectionLoaderProps extends BrandLoaderPanelProps {
  containerClassName?: string;
}

interface BrandInlineLoaderProps {
  label?: string;
  className?: string;
}

export const SLOW_AFTER_MS = 8000;
export const SLOW_MESSAGE = 'This is taking longer than usual. A slow connection can do this.';

const MARK_HEIGHT = { page: 72, compact: 44 } as const;

/**
 * The mark's ring as a CSS mask. The ring is an HTML box cut to this shape,
 * with the travelling stroke turning inside it, so the stroke can never show
 * in the two gaps the needle passes through.
 */
const RING_MASK = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${MARK_VIEW.x} ${MARK_VIEW.y} ${MARK_VIEW.w} ${MARK_VIEW.h}'>${MARK_RING.map(
    (d) => `<path d='${d}'/>`,
  ).join('')}</svg>`,
)}")`;

function LoaderMark({ height }: { height: number }) {
  const style = {
    width: markWidth(height),
    height,
    '--nwl-ring-mask': RING_MASK,
  } as CSSProperties;
  return (
    <span className="nwl-mark" style={style} aria-hidden="true">
      <span className="nwl-ring">
        <span className="nwl-sweep" />
      </span>
      <BrandLoaderMark className="nwl-needle" height={height} needleOnly />
    </span>
  );
}

/** True once the loader has been on screen for SLOW_AFTER_MS. */
function useSlowLoad(): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return slow;
}

export function BrandLoaderPanel({ title, compact = false, className }: BrandLoaderPanelProps) {
  const slow = useSlowLoad();
  return (
    <div
      className={cn('nwl-panel', compact && 'nwl-compact', className)}
      role="status"
      aria-live="polite"
    >
      <LoaderMark height={compact ? MARK_HEIGHT.compact : MARK_HEIGHT.page} />
      <div className="nwl-words">
        {title ? <p className="nwl-title">{title}</p> : <span className="sr-only">Loading</span>}
        {slow ? <p className="nwl-slow">{SLOW_MESSAGE}</p> : null}
      </div>
    </div>
  );
}

export function BrandPageLoader({ containerClassName, ...panelProps }: BrandPageLoaderProps) {
  return (
    <div className={cn('nwl-page', containerClassName)}>
      <BrandLoaderPanel {...panelProps} />
    </div>
  );
}

export function BrandSectionLoader({
  containerClassName,
  compact = true,
  ...panelProps
}: BrandSectionLoaderProps) {
  return (
    // Layout stays in Tailwind classes so a caller's containerClassName (HistoryPage
    // passes py-4) can override it. brand-loader.css is unlayered, so a padding
    // set there would beat Tailwind's layered utilities.
    <div className={cn('flex items-center justify-center py-12', containerClassName)}>
      <BrandLoaderPanel compact={compact} {...panelProps} />
    </div>
  );
}

/** Spans only, so it can sit inside a <p> or a button label. */
export function BrandInlineLoader({ label = 'Loading…', className }: BrandInlineLoaderProps) {
  return (
    <span className={cn('nwl-inline', className)} role="status" aria-live="polite">
      <span className="nwl-dial" aria-hidden="true">
        <span className="nwl-sweep" />
      </span>
      <span>{label}</span>
    </span>
  );
}
