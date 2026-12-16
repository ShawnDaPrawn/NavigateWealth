/**
 * How much smaller to draw an A4 page so it fits the builder's page column
 * without sideways scrolling: 1 when it fits, less on a phone or a narrow
 * column. Measures the scroll container the ref is put on, less its padding.
 */
import { useEffect, useRef, useState } from 'react';

const A4_WIDTH_PX = (210 / 25.4) * 96;

export function usePageFit<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const style = getComputedStyle(el);
      const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      setFit(room > 0 ? Math.min(1, Math.floor((room / A4_WIDTH_PX) * 1000) / 1000) : 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, fit] as const;
}
