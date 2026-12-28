import { useEffect, type RefObject } from 'react';
import { keyboardHolder } from './useReturnFocus';

/**
 * For the box of a chat. It is switched off while its answer is on the way, and a browser
 * takes the keyboard out of a field that is switched off, so every next message began with
 * a press into the box. Hands the keyboard back once the answer is there, unless it went
 * somewhere else meanwhile.
 */
export function useKeyboardBack(box: RefObject<HTMLElement | null>, busy: boolean) {
  useEffect(() => {
    if (busy || document.activeElement !== document.body) return;
    // The "Send" button beside the box counts too.
    if (box.current?.parentElement?.contains(keyboardHolder())) {
      box.current.focus({ preventScroll: true });
    }
  }, [box, busy]);
}
