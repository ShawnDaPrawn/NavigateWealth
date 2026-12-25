import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';

/** What happened when the address asked for a record. */
export type RecordOpenResult = 'opened' | 'waiting' | 'missing';

/**
 * Keeps the open record of a list page in the address bar (design system:
 * records are pages with their own address).
 *
 * The page keeps owning its state; this hook only keeps the two in step:
 * - opening a record in the UI adds `?<key>=<id>` (a new history entry, so
 *   Back returns to the list);
 * - closing it removes the parameter;
 * - Back, Forward, a reload or a pasted link change the address, and the
 *   hook asks the page to open or close to match.
 *
 * `openFromUrl` returns 'waiting' while the list is still loading; the hook
 * asks again when `ready` changes. 'missing' drops the parameter.
 */
/**
 * The address this tick's record writes have built so far. Two pages swapping
 * (Review → Complete on behalf) each write their own key in the same effect
 * pass; both writes would otherwise start from the same old address, so the
 * second would put back the key the first had removed. Cleared once the tick
 * is over.
 */
let inFlight: URLSearchParams | null = null;

export function useRecordInUrl(
  key: string,
  openId: string | null,
  {
    ready,
    openFromUrl,
    closeFromUrl,
  }: {
    ready: boolean;
    openFromUrl: (id: string) => RecordOpenResult;
    /**
     * The address no longer names a record. `previousId` is the record it
     * named; a page that has just opened a different record (in the same
     * update, e.g. from global search) should ignore the call.
     */
    closeFromUrl: (previousId: string | null) => void;
  },
) {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlId = searchParams.get(key);
  // The id the page and the address last agreed on.
  const synced = useRef<string | null>(null);
  // What the address said when the page last wrote to it, until it says something else.
  const behind = useRef<{ urlId: string | null } | null>(null);
  const openRef = useRef(openFromUrl);
  const closeRef = useRef(closeFromUrl);
  openRef.current = openFromUrl;
  closeRef.current = closeFromUrl;

  useEffect(() => {
    const setParam = (id: string | null) =>
      setSearchParams((current) => {
        const params = new URLSearchParams(inFlight ?? current);
        if (id) params.set(key, id);
        else params.delete(key);
        if (!inFlight) queueMicrotask(() => (inFlight = null));
        inFlight = params;
        return params;
      });

    // A write reaches the address a render later. Until then the address is old,
    // not changed: following it would reopen a record that was just closed.
    const waiting = behind.current?.urlId === urlId;
    if (!waiting || urlId === synced.current) behind.current = null;

    if (urlId !== synced.current && !waiting) {
      // The address changed on its own: follow it.
      if (!urlId) {
        const previousId = synced.current;
        synced.current = null;
        closeRef.current(previousId);
        return;
      }
      if (openId === urlId) {
        synced.current = urlId;
        return;
      }
      const result = openRef.current(urlId);
      if (result === 'opened') synced.current = urlId;
      else if (result === 'missing') {
        synced.current = null;
        setParam(null);
      }
      return;
    }

    if (openId !== synced.current) {
      // The page opened or closed a record: write it down.
      synced.current = openId;
      behind.current = { urlId };
      setParam(openId);
    }
  }, [key, urlId, openId, ready, setSearchParams]);
}
