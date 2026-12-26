/**
 * Draws a long list a hundred rows at a time: the library can hold thousands
 * of funds, more than a phone draws quickly. Searches still go through all of
 * them; only the drawing stops short.
 */
import { useState, type ReactNode } from 'react';

import { DsButton } from '../../../layout/page';

export const ROWS_SHOWN = 100;

/** `of` names what is listed (the search, say): when it changes, the list starts over. */
export function useShowMore<T>(
  rows: readonly T[],
  of: string,
): { visible: readonly T[]; more: ReactNode } {
  const [shown, setShown] = useState({ of, count: ROWS_SHOWN });
  const count = shown.of === of ? shown.count : ROWS_SHOWN;
  const left = rows.length - count;
  return {
    visible: rows.slice(0, count),
    more: left > 0 && (
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-nw-line-soft px-4 py-3">
        <span className="ds-meta tabular-nums">
          Showing {count} of {rows.length}
        </span>
        <DsButton
          className="max-md:h-11"
          onClick={() => setShown({ of, count: count + ROWS_SHOWN })}
        >
          Show {Math.min(left, ROWS_SHOWN)} more
        </DsButton>
      </div>
    ),
  };
}
