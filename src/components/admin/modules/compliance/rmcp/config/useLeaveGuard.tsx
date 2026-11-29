/**
 * Asks before unsaved RMCP changes are lost: when the person switches tab or
 * module (through the app's unsaved-changes registry), follows a link inside
 * the screen (`tryAction`), or closes the browser tab.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBeforeUnload } from 'react-router';
import {
  UnsavedChangesDialog,
  useOptionalUnsavedChangesRegistry,
} from '../../../../../shared/unsaved-changes';

export function useLeaveGuard({
  id,
  dirty,
  onSave,
  onDiscard,
  message,
}: {
  id: string;
  dirty: boolean;
  /** Resolves true when the changes were saved. */
  onSave: () => Promise<boolean>;
  onDiscard: () => void;
  message: string;
}) {
  const registry = useOptionalUnsavedChangesRegistry();
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const tryAction = useCallback((action: () => void) => {
    if (dirtyRef.current) setPending(() => action);
    else action();
  }, []);

  useEffect(() => {
    if (!registry) return;
    registry.register({ id, isDirty: dirty, tryAction });
    return () => registry.unregister(id);
  }, [registry, id, dirty, tryAction]);

  useBeforeUnload(
    useCallback(
      (event) => {
        if (dirty) event.preventDefault();
      },
      [dirty],
    ),
  );

  const leave = () => {
    const action = pending;
    setPending(null);
    action?.();
  };

  const leaveDialog = (
    <UnsavedChangesDialog
      open={pending !== null}
      message={message}
      isSaving={saving}
      onStay={() => setPending(null)}
      onDiscard={() => {
        onDiscard();
        leave();
      }}
      onSaveAndLeave={() => {
        setSaving(true);
        void onSave()
          .then((ok) => (ok ? leave() : setPending(null)))
          .finally(() => setSaving(false));
      }}
    />
  );

  return { tryAction, leaveDialog };
}
