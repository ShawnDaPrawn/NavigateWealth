import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import {
  BrandInlineLoader,
  BrandLoaderPanel,
  BrandPageLoader,
  BrandSectionLoader,
  SLOW_AFTER_MS,
  SLOW_MESSAGE,
} from '../brand-loader';
import { MARK_RING } from '../brand-loader-geometry';
import { BrandLoaderMark } from '../brand-loader-mark';

const css = readFileSync(
  join(process.cwd(), 'src', 'components', 'ui', 'brand-loader.css'),
  'utf8',
);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('BrandPageLoader', () => {
  it('shows the mark and no words when the caller names nothing', () => {
    const { container } = render(<BrandPageLoader />);
    const status = screen.getByRole('status');
    expect(container.querySelector('.nwl-page .nwl-mark')).not.toBeNull();
    expect(container.querySelector('.nwl-title')).toBeNull();
    // Still announced: the only text is for screen readers.
    expect(status.textContent).toBe('Loading');
    expect(status.querySelector('.sr-only')?.textContent).toBe('Loading');
  });

  it('shows the caller’s title, once', () => {
    render(<BrandPageLoader title="Loading your profile" />);
    expect(screen.getByRole('status').textContent).toBe('Loading your profile');
  });

  it('is one object: no tape, no second compass, no footer line', () => {
    const { container } = render(<BrandPageLoader title="Loading your profile" />);
    expect(container.querySelectorAll('.nwl-mark')).toHaveLength(1);
    expect(container.querySelectorAll('svg')).toHaveLength(1);
    expect(container.querySelectorAll('text')).toHaveLength(0);
    expect(container.textContent).not.toMatch(/FSP|Plotting/);
  });
});

describe('slow-load message', () => {
  it('appears under the mark after SLOW_AFTER_MS, and not before', () => {
    vi.useFakeTimers();
    render(<BrandLoaderPanel title="Loading your profile" />);
    expect(screen.queryByText(SLOW_MESSAGE)).toBeNull();

    act(() => {
      vi.advanceTimersByTime(SLOW_AFTER_MS - 1);
    });
    expect(screen.queryByText(SLOW_MESSAGE)).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    // Inside the live region, so a screen reader hears it arrive.
    expect(screen.getByRole('status').contains(screen.getByText(SLOW_MESSAGE))).toBe(true);
    expect(screen.getByText('Loading your profile')).toBeTruthy();
  });

  it('appears on a loader that has no title', () => {
    vi.useFakeTimers();
    render(<BrandPageLoader />);
    act(() => {
      vi.advanceTimersByTime(SLOW_AFTER_MS);
    });
    expect(screen.getByText(SLOW_MESSAGE)).toBeTruthy();
  });

  it('stops its timer when it unmounts', () => {
    vi.useFakeTimers();
    const { unmount } = render(<BrandLoaderPanel />);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('compass mark', () => {
  it('draws a still needle, in ink and violet, inside a ring that carries the motion', () => {
    const { container } = render(<BrandLoaderPanel />);
    const mark = container.querySelector('.nwl-mark') as HTMLElement;
    expect(mark.getAttribute('aria-hidden')).toBe('true');

    // The needle is the only drawing: south in ink, north in violet, no ring paths.
    const needle = mark.querySelectorAll('svg.nwl-needle path');
    expect(needle).toHaveLength(2);
    expect((needle[0] as SVGPathElement).style.fill).toContain('--nwl-m-ink');
    expect((needle[1] as SVGPathElement).style.fill).toContain('--nwl-m-needle');
    // No gradients in the drawing: the identity is flat ink and violet.
    expect(mark.querySelectorAll('linearGradient')).toHaveLength(0);

    // The ring is a box with one moving child, the stroke.
    expect(mark.querySelectorAll('.nwl-ring > .nwl-sweep')).toHaveLength(1);
  });

  it('cuts the ring from the same two arcs the whole mark is drawn with', () => {
    const { container } = render(<BrandLoaderPanel />);
    const mark = container.querySelector('.nwl-mark') as HTMLElement;
    const mask = decodeURIComponent(mark.style.getPropertyValue('--nwl-ring-mask'));
    expect(mask.startsWith('url("data:image/svg+xml,')).toBe(true);
    for (const arc of MARK_RING) expect(mask).toContain(arc);

    const whole = render(<BrandLoaderMark height={58} />).container;
    const drawn = Array.from(whole.querySelectorAll('path')).map((p) => p.getAttribute('d'));
    expect(drawn).toHaveLength(4);
    for (const arc of MARK_RING) expect(drawn).toContain(arc);
  });

  it('draws smaller in a section than on a page', () => {
    const { container } = render(
      <>
        <BrandPageLoader />
        <BrandSectionLoader />
      </>,
    );
    const heights = Array.from(container.querySelectorAll('svg.nwl-needle')).map((svg) =>
      Number(svg.getAttribute('height')),
    );
    expect(heights).toEqual([72, 44]);
    // The ring's box is the needle's box, so the two always register.
    const boxes = Array.from(container.querySelectorAll<HTMLElement>('.nwl-mark')).map((m) => [
      m.style.width,
      m.style.height,
    ]);
    expect(boxes).toEqual([
      ['64px', '72px'],
      ['39px', '44px'],
    ]);
  });
});

describe('motion', () => {
  const rule = (selector: string) => {
    const at = css.indexOf(`\n${selector} {`);
    expect(at, `${selector} is in brand-loader.css`).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf('}', at));
  };

  it('moves one thing, by transform only, so it keeps turning while a page is parsed', () => {
    const animated = css.match(/^\s*animation:\s*nwl-[a-z]+/gm) ?? [];
    expect(animated.map((a) => a.trim().replace('animation: ', '')).sort()).toEqual([
      'nwl-fade', // the inline loader appearing
      'nwl-fade', // the panel appearing
      'nwl-fade', // the slow message appearing
      'nwl-turn', // the stroke
    ]);
    expect(rule('.nwl-sweep')).toContain('animation: nwl-turn');
    const turn = css.slice(css.indexOf('@keyframes nwl-turn'));
    expect(turn.slice(0, turn.indexOf('@', 1))).toMatch(/transform: rotate\(360deg\)/);
    // Nothing that needs layout or paint each frame (comments aside).
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).not.toMatch(/stroke-dash|background-position|mask-position/);
  });

  it('holds back for 250 ms so a fast route change never flashes a loader', () => {
    expect(rule('.nwl-panel')).toMatch(/animation: nwl-fade [\d.]+s ease 250ms both/);
  });

  it('rests on the whole mark in full ink under reduced motion', () => {
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/\.nwl-ring \.nwl-sweep \{\s*display: none;/);
    expect(reduced).toMatch(/\.nwl-ring::before \{\s*opacity: 1;/);
  });
});

describe('BrandSectionLoader', () => {
  it('lets the caller override its padding', () => {
    const { container } = render(<BrandSectionLoader containerClassName="py-4" />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.classList.contains('py-4')).toBe(true);
    expect(wrapper.classList.contains('py-12')).toBe(false);
  });
});

describe('BrandInlineLoader', () => {
  it('renders as spans so it can sit inside a paragraph', () => {
    const { container } = render(
      <p>
        <BrandInlineLoader label="Loading messages..." />
      </p>,
    );
    expect(screen.getByRole('status').textContent).toBe('Loading messages...');
    expect(container.querySelector('p div')).toBeNull();
    expect(container.querySelector('p svg')).toBeNull();
    expect(container.querySelectorAll('.nwl-inline > .nwl-dial > .nwl-sweep')).toHaveLength(1);
  });
});
