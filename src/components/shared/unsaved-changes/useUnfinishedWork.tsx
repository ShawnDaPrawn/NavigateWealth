/**
 * For a page that only its own last button stores: a needs analysis, a new
 * client, a policy. It asks before the page is left with something filled in,
 * whichever way that happens: a link on the page (`leave`), another tab, client
 * or module, the browser's Back, or closing the window.
 *
 * Most of them have nothing to save half way, so the question has no "Save & Leave". A page
 * that can store what is there, as a draft say, passes `onSave`.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import type { KeyboardEvent, SyntheticEvent } from 'react';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';
import { useOptionalUnsavedChangesRegistry } from './UnsavedChangesRegistry';
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard';

export function useUnfinishedWork({
  unfinished,
  message,
  onSave,
  onDiscard,
  ownParams,
}: {
  unfinished: boolean;
  message: string;
  onSave?: () => Promise<boolean>;
  /** For a page that can stay open once the changes are discarded: put back what was there. */
  onDiscard?: () => void;
  /** Address parameters that only switch the view inside the page. A constant, not a new array. */
  ownParams?: readonly string[];
}) {
  const id = useId();
  const registry = useOptionalUnsavedChangesRegistry();
  const { dialogProps, tryAction, markResolved } = useUnsavedChangesGuard({
    isDirty: unfinished,
    message,
    onSave,
    onDiscard,
    ownParams,
  });

  useEffect(() => {
    if (!registry) return;
    registry.register({ id, isDirty: unfinished, tryAction, ownParams });
    return () => registry.unregister(id);
  }, [registry, id, unfinished, tryAction, ownParams]);

  return {
    /** Run what leaves the page, after the question if there is something to lose. */
    leave: tryAction,
    /** It is stored now: whatever leaves the page next need not ask. */
    finish: markResolved,
    leaveDialog: <UnsavedChangesDialog {...dialogProps} />,
  };
}

/** What an answer is chosen on. A list of options stands in a window of its own. */
const ANSWERS = '[role=option],[role=checkbox],[role=radio],[role=switch],[aria-pressed]';

/**
 * Tells whether somebody has filled something in on a part of the page, for forms
 * that do not know it themselves. Typing counts and so does choosing an answer;
 * opening a tab or reading a hint does not. Spread `watch` on the part.
 */
export function useFilledIn() {
  const [filledIn, setFilledIn] = useState(false);
  const mark = useCallback(() => setFilledIn(true), []);
  const chosen = useCallback((event: SyntheticEvent) => {
    if ((event.target as Element).closest?.(ANSWERS)) setFilledIn(true);
  }, []);
  const pressed = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') chosen(event);
    },
    [chosen],
  );
  return { filledIn, watch: { onChange: mark, onClick: chosen, onKeyDown: pressed } };
}
