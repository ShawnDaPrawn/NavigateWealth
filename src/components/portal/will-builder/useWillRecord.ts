/**
 * One of the person's wills, read from the server and read again while it is
 * still on its way: every few seconds while it is being drafted, and every
 * half minute while an adviser holds it, so a will the adviser releases
 * appears on a page the person left open.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { willsApi, WillsApiError, type WillView } from '../../../utils/wills/willsApi';

/** How often a will that is being drafted is asked after. */
export const POLL_EVERY_MS = 4000;
/** How often a will an adviser holds is asked after. */
export const HELD_POLL_EVERY_MS = 30_000;

/** How long to wait before asking after a will again, or null when it has arrived. */
function nextReadIn(status: WillView['status'] | undefined): number | null {
  if (status === 'drafting') return POLL_EVERY_MS;
  if (status === 'held_for_review') return HELD_POLL_EVERY_MS;
  return null;
}

export type WillRecordPhase = 'loading' | 'ready' | 'missing' | 'failed';

export function useWillRecord(willId: string) {
  const [phase, setPhase] = useState<WillRecordPhase>('loading');
  const [view, setView] = useState<WillView | null>(null);
  const [attempt, setAttempt] = useState(0);
  const shown = useRef<WillView | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const read = async () => {
      try {
        const next = await willsApi.get(willId);
        if (cancelled) return;
        shown.current = next;
        setView(next);
        setPhase('ready');
        const wait = nextReadIn(next.status);
        if (wait !== null) timer = setTimeout(read, wait);
      } catch (error) {
        if (cancelled) return;
        const wait = nextReadIn(shown.current?.status);
        if (error instanceof WillsApiError && error.status === 404) {
          setPhase('missing');
        } else if (wait !== null) {
          // A will on its way stays on screen through a dropped connection,
          // and is asked after again at the next turn.
          timer = setTimeout(read, wait);
        } else if (!shown.current) {
          setPhase('failed');
        }
      }
    };

    shown.current = null;
    setPhase('loading');
    setView(null);
    void read();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [willId, attempt]);

  /** Puts a newer copy of the will on screen, such as the one issuing returns. */
  const show = useCallback((next: WillView) => {
    shown.current = next;
    setView(next);
  }, []);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);

  return { phase, view, show, reload };
}
