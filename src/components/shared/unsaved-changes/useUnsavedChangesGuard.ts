import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker, useBeforeUnload } from 'react-router';
import type { UnsavedChangesGuardOptions } from './types';

const DEFAULT_MESSAGE = 'You have unsaved changes. Would you like to save before leaving?';

const NONE: readonly string[] = [];

type PendingAction = (() => void) | null;

/** The query string without the parameters a page keeps for its own views. */
function searchWithout(search: string, params: readonly string[]): string {
  const rest = new URLSearchParams(search);
  params.forEach((param) => rest.delete(param));
  return rest.toString();
}

const moduleOf = (search: string) => new URLSearchParams(search).get('module') ?? '';

export function useUnsavedChangesGuard({
  isDirty,
  onSave,
  onDiscard,
  enabled = true,
  message = DEFAULT_MESSAGE,
  ownParams = NONE,
  lastsWithModule = false,
}: UnsavedChangesGuardOptions) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const pendingActionRef = useRef<PendingAction>(null);
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  const shouldBlockNavigation = enabled && isDirty;

  useBeforeUnload(
    useCallback(
      (event) => {
        if (shouldBlockNavigation) {
          event.preventDefault();
        }
      },
      [shouldBlockNavigation],
    ),
  );

  const blocker = useBlocker(
    useCallback(
      ({
        currentLocation,
        nextLocation,
      }: {
        currentLocation: { pathname: string; search: string; hash: string };
        nextLocation: { pathname: string; search: string; hash: string };
      }) => {
        if (!enabled || !isDirtyRef.current) return false;
        const place = (search: string) =>
          lastsWithModule ? moduleOf(search) : searchWithout(search, ownParams);
        return (
          currentLocation.pathname !== nextLocation.pathname ||
          place(currentLocation.search) !== place(nextLocation.search) ||
          currentLocation.hash !== nextLocation.hash
        );
      },
      [enabled, ownParams, lastsWithModule],
    ),
  );

  const clearPending = useCallback(() => {
    pendingActionRef.current = null;
  }, []);

  const closeDialog = useCallback(() => {
    setDialogOpen(false);
    clearPending();
  }, [clearPending]);

  const runPendingAction = useCallback(() => {
    const action = pendingActionRef.current;
    clearPending();
    setDialogOpen(false);
    action?.();
  }, [clearPending]);

  /**
   * The person has answered (saved, or chose to discard), so nothing is
   * unsaved any more. `isDirty` only says so after the next render, and the
   * action they were waiting for runs before that. It usually passes through
   * another check on its way (the registry in `useUrlState`, the router
   * blocker), which read the old value and asked the same question again:
   * the dialog stayed open after "Save & Leave" and after "Discard Changes".
   * The next render sets the ref from `isDirty` again either way.
   */
  const markResolved = useCallback(() => {
    isDirtyRef.current = false;
  }, []);

  const openDialog = useCallback((action: () => void) => {
    pendingActionRef.current = action;
    setDialogOpen(true);
  }, []);

  const tryAction = useCallback(
    (action: () => void) => {
      if (!enabled || !isDirtyRef.current) {
        action();
        return;
      }
      openDialog(action);
    },
    [enabled, openDialog],
  );

  const handleStay = useCallback(() => {
    if (blocker.state === 'blocked') {
      blocker.reset();
    }
    closeDialog();
  }, [blocker, closeDialog]);

  const handleDiscard = useCallback(() => {
    onDiscard?.();
    markResolved();
    if (blocker.state === 'blocked') {
      // The page may stay mounted after the navigation (a change of ?tab=).
      closeDialog();
      blocker.proceed();
      return;
    }
    runPendingAction();
  }, [blocker, closeDialog, markResolved, onDiscard, runPendingAction]);

  const handleSaveAndLeave = useCallback(async () => {
    if (!onSave) return;
    setIsSaving(true);
    try {
      const saved = await onSave();
      if (!saved) {
        if (blocker.state === 'blocked') {
          blocker.reset();
        }
        closeDialog();
        return;
      }

      markResolved();
      if (blocker.state === 'blocked') {
        closeDialog();
        blocker.proceed();
        return;
      }

      runPendingAction();
    } finally {
      setIsSaving(false);
    }
  }, [blocker, closeDialog, markResolved, onSave, runPendingAction]);

  // The state alone can read "blocked" twice in a row, and the second attempt to
  // leave then went unasked. Every attempt has a location of its own.
  useEffect(() => {
    if (blocker.state === 'blocked' && enabled && isDirtyRef.current) {
      pendingActionRef.current = null;
      setDialogOpen(true);
    }
  }, [blocker.state, blocker.location, enabled]);

  return {
    dialogProps: {
      open: dialogOpen,
      message,
      isSaving,
      onStay: handleStay,
      onDiscard: handleDiscard,
      onSaveAndLeave: onSave && handleSaveAndLeave,
    },
    tryAction,
    markResolved,
  };
}
