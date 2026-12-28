/** Where the slash menu stands: under the line, or above it when there is more room there. */
export type SlashMenuPlace = { left: number } & ({ top: number } | { bottom: number });

// The menu's width and greatest height (w-72, max-h-80), and the space around it.
const WIDTH = 288;
const HEIGHT = 320;
const GAP = 8;

/**
 * Somebody who writes at the end of an article has the cursor at the foot of the
 * window, and the menu used to open below its edge.
 */
export function slashMenuPlace(
  cursor: { top: number; bottom: number; left: number },
  view: { innerWidth: number; innerHeight: number },
): SlashMenuPlace {
  const left = Math.max(GAP, Math.min(cursor.left, view.innerWidth - WIDTH - GAP));
  const below = view.innerHeight - cursor.bottom;
  return below < HEIGHT + 2 * GAP && cursor.top > below
    ? { left, bottom: view.innerHeight - cursor.top + GAP }
    : { left, top: cursor.bottom + GAP };
}
