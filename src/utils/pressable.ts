import type { KeyboardEvent } from 'react';

/**
 * What a box needs to be pressed like a button, with the keyboard too.
 *
 * Only for a box without controls of its own. One that holds buttons keeps its
 * `onClick`, and its name becomes a `<button>` whose press reaches the box.
 */
export function pressable(onPress: () => void) {
  return {
    role: 'button',
    tabIndex: 0,
    onClick: () => onPress(),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.target !== event.currentTarget) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      onPress();
    },
  };
}
