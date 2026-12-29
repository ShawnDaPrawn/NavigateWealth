import { createElement, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';

/**
 * What has the keyboard, also once it is switched off: a button that is disabled
 * while it fetches loses the keyboard before its window opens.
 */
let holder: Element | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', ({ target }) => (holder = target as Element));
  document.addEventListener('focusout', ({ target }) => {
    if (!(target as Element).matches(':disabled')) holder = null;
  });
}

/** What has the keyboard, or had it when it was switched off and nothing took it since. */
export const keyboardHolder = () => holder;

/** A menu closes behind the window it opens, so its button stands for the menu. */
function placeInPage(): HTMLElement | null {
  const focused = document.activeElement;
  const active = focused === document.body && holder?.isConnected ? holder : focused;
  const menu = active?.closest('[role="menu"]');
  const place = menu ? document.getElementById(menu.getAttribute('aria-labelledby') ?? '') : active;
  return place instanceof HTMLElement && place !== document.body ? place : null;
}

/** A tab that opens a window would open it again on getting the focus: the tab open now stands for it. */
function openTab(place: HTMLElement): HTMLElement {
  const tabs = place.closest('[role="tablist"]');
  return tabs?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? place;
}

/**
 * Stands inside the window, so it is drawn when the window opens. It has to look
 * while it is drawn: a field with `autoFocus` has the keyboard before any effect
 * runs, and Radix then says nothing of the opening.
 */
function PlaceBefore({ before }: { before: MutableRefObject<HTMLElement | null> }) {
  const [place] = useState(placeInPage);
  useLayoutEffect(() => {
    // A window that is drawn anew for each field has just taken the last one off
    // the page: the place before the first field still stands.
    if (place?.isConnected) before.current = place;
  }, [place, before]);
  return null;
}

/**
 * Puts the keyboard back where it was once a window closes. `placeBefore` goes
 * inside the window's content, and `onCloseAutoFocus` on it.
 *
 * Radix does so only for a window that its own `Trigger` opens. Nearly all of
 * ours open by a state, and closing one left the keyboard at the top of the page.
 */
export function useReturnFocus(closing?: (event: Event) => void) {
  const before = useRef<HTMLElement | null>(null);
  return {
    placeBefore: createElement(PlaceBefore, { before }),
    onCloseAutoFocus: (event: Event) => {
      closing?.(event);
      // Whatever took the focus while the window closed keeps it.
      if (event.defaultPrevented || document.activeElement !== document.body) return;
      if (!before.current?.isConnected) return;
      event.preventDefault();
      openTab(before.current).focus({ preventScroll: true });
    },
  };
}
