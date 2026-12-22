/**
 * A suggestion as the reviewer opened it. The list refreshes every minute,
 * and an agent may send newer text meanwhile: the page keeps what the
 * reviewer is editing and offers the newer text instead of swapping it in.
 * Publishing or discarding acts on the opened revision, which the server
 * refuses once it is out of date, so newer text is never settled unseen.
 */
import { useState } from 'react';

export function useOpenedSuggestion<T extends { revision: string }>(live: T | undefined) {
  const [opened, setOpened] = useState(live);
  // Adopt the first copy to load; after that only the reviewer changes it.
  if (live && !opened) setOpened(live);
  return {
    opened,
    newer: live && opened && live.revision !== opened.revision ? live : undefined,
    settled: Boolean(opened && !live),
    show: (next: T) => setOpened(next),
  };
}
