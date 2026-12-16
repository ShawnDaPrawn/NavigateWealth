import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@/test/utils';
import { usePageFit } from '../hooks/usePageFit';

// jsdom has no layout and no ResizeObserver: the column's width is set by
// hand and the observers are recorded so a test can fire them.
let width = 0;
const observers = new Set<FakeObserver>();

class FakeObserver {
  watched = new Set<Element>();
  constructor(private readonly callback: () => void) {
    observers.add(this);
  }
  observe(el: Element) {
    this.watched.add(el);
  }
  unobserve(el: Element) {
    this.watched.delete(el);
  }
  disconnect() {
    this.watched.clear();
    observers.delete(this);
  }
  fire() {
    this.callback();
  }
}

function resize(to: number) {
  width = to;
  act(() => observers.forEach((o) => o.watched.size && o.fire()));
}

function Harness({ show }: { show: boolean }) {
  const [ref, fit] = usePageFit<HTMLDivElement>();
  return (
    <>
      <output>{fit}</output>
      {show ? <div ref={ref} data-testid="column" /> : <p>Fill view</p>}
    </>
  );
}

const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
const originalObserver = globalThis.ResizeObserver;

beforeEach(() => {
  width = 1000;
  observers.clear();
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => width,
  });
  globalThis.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver;
});

afterEach(() => {
  if (originalClientWidth) {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
  }
  globalThis.ResizeObserver = originalObserver;
});

const fit = () => Number(screen.getByRole('status').textContent);

describe('usePageFit', () => {
  it('draws the page full size when it fits and smaller when it does not', () => {
    render(<Harness show />);
    expect(fit()).toBe(1);
    resize(397);
    expect(fit()).toBeCloseTo(0.5, 2);
  });

  it('follows the new page column after the Fill view replaces it and it comes back', () => {
    const { rerender } = render(<Harness show />);
    rerender(<Harness show={false} />);
    width = 397;
    rerender(<Harness show />);
    expect(fit()).toBeCloseTo(0.5, 2);

    const column = screen.getByTestId('column');
    const watching = [...observers].filter((o) => o.watched.has(column));
    expect(watching).toHaveLength(1);
    expect(observers.size).toBe(1);

    resize(1000);
    expect(fit()).toBe(1);
  });
});
