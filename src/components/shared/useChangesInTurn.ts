/**
 * For a record that every change rewrites whole on the server: of two changes
 * sent together the older one can be stored last. Here a change waits for the
 * one before it, and the record is read again only when no change is open.
 */
import { useState } from 'react';

function changesInTurn() {
  let started = 0;
  let open = 0;
  let last: Promise<unknown> = Promise.resolve();

  return {
    /** Sends the change once those before it are done, whether they worked or not. */
    inTurn<T>(change: () => Promise<T>): Promise<T> {
      started += 1;
      open += 1;
      const result = last.then(change).finally(() => {
        open -= 1;
      });
      last = result.catch(() => undefined);
      return result;
    },
    /** Reads when nothing is open, and once more when a change came in meanwhile. */
    async readNewest<T>(read: () => Promise<T>): Promise<T> {
      for (;;) {
        while (open > 0) await last;
        const before = started;
        const found = await read();
        if (started === before) return found;
      }
    },
  };
}

export function useChangesInTurn() {
  return useState(changesInTurn)[0];
}
