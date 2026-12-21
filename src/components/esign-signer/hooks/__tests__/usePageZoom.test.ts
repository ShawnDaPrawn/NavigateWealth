/**
 * usePageZoom: the signing page opens fitted to a phone's width from the PDF's
 * own page width, steps 10 points at a time between its limits, and lets a
 * wide page fitted below 50% zoom back out to where it opened.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { usePageZoom } from '../usePageZoom';

const LETTER = { width: 612, height: 792 };
const startWidth = window.innerWidth;

afterEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: startWidth });
});

/** The hook with its zoom state, its document area a given width, then the PDF's page sizes. */
function mount(
  screenWidth: number,
  areaWidth: number,
  pages: { width: number; height: number }[],
  start = 100,
) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: screenWidth });
  const area = document.createElement('main');
  Object.defineProperty(area, 'clientWidth', { configurable: true, value: areaWidth });
  const hook = renderHook(
    ({ dims }) => {
      const [zoom, setZoom] = useState(start);
      return { zoom, ...usePageZoom(zoom, setZoom, dims) };
    },
    { initialProps: { dims: [] as { width: number; height: number }[] } },
  );
  act(() => hook.result.current.docRef(area));
  hook.rerender({ dims: pages });
  return hook;
}

describe('usePageZoom', () => {
  it("fits a phone to the PDF's own page width, not an A4 guess", () => {
    const { result } = mount(390, 366, [LETTER], 60);
    // 366 / 612 = 59.8%: the A4 guess (60%) would hang off the screen.
    expect(result.current.zoom).toBe(59);
    expect(result.current.zoomMin).toBe(50);
  });

  it('fits a wide page below 50% and lets the signer zoom back out to it', () => {
    const { result } = mount(390, 366, [{ width: 1191, height: 842 }], 60);
    expect(result.current.zoom).toBe(30);
    expect(result.current.zoomMin).toBe(30);
    act(() => result.current.handleZoomIn());
    expect(result.current.zoom).toBe(40);
    act(() => result.current.handleZoomOut());
    act(() => result.current.handleZoomOut());
    expect(result.current.zoom).toBe(30);
  });

  it('leaves a wide screen at 100% when the page fits, and fits it when it does not', () => {
    expect(mount(1280, 1216, [LETTER]).result.current.zoom).toBe(100);
    expect(mount(1000, 700, [{ width: 842, height: 595 }]).result.current.zoom).toBe(83);
  });

  it('fits once: a later change of page sizes keeps the zoom the signer chose', () => {
    const hook = mount(390, 366, [LETTER], 60);
    act(() => hook.result.current.handleZoomIn());
    expect(hook.result.current.zoom).toBe(69);
    hook.rerender({ dims: [{ width: 595, height: 842 }] });
    expect(hook.result.current.zoom).toBe(69);
  });

  it('steps 10 points at a time between 50% and 200%', () => {
    const { result } = mount(1280, 1216, [LETTER], 190);
    act(() => result.current.handleZoomIn());
    expect(result.current.zoom).toBe(200);
    act(() => result.current.handleZoomIn());
    expect(result.current.zoom).toBe(200);
    for (let i = 0; i < 20; i++) act(() => result.current.handleZoomOut());
    expect(result.current.zoom).toBe(50);
  });
});

describe('the page box CSS', () => {
  // A cap on the page's width held the box narrower than its drawing, which
  // cropped the drawing and moved the fields; an animated width let them part
  // for its duration. Both designs size the page box exactly instead.
  it('neither caps nor animates the Navigator page box', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/site/styles/esign.css'), 'utf8');
    const rule = css.match(/\.nw-site \.nwes-page \{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).not.toMatch(/max-width|transition/);
  });
});
