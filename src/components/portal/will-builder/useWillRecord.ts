/**
 * One of the person's wills, read from the server and read again every few
 * seconds while it is still being drafted.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { willsApi, WillsApiError, type WillView } from '../../../utils/wills/willsApi';

/** How often a will that is being drafted is asked after. */
export const POLL_EVERY_MS = 4000;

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
        if (next.status === 'drafting') timer = setTimeout(read, POLL_EVERY_MS);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof WillsApiError && error.status === 404) {
          setPhase('missing');
        } else if (shown.current?.status === 'drafting') {
          // A draft on screen stays there through a dropped connection, and
          // is asked after again at the next turn.
          timer = setTimeout(read, POLL_EVERY_MS);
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
