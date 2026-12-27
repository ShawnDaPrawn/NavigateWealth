/**
 * useAutoSave — Debounced auto-save for notes
 *
 * Tracks dirty state and debounces saves at a configurable interval.
 * Only fires for existing notes (not new ones).
 *
 * §6 — Hook layer; no business logic
 * §11.1 — Local UI state management
 */

import { useRef, useEffect, useCallback, useMemo, useState } from 'react';
import type { UpdateNoteInput } from '../types';

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface UseAutoSaveOptions {
  /** The note ID (if editing an existing note) */
  noteId: string | undefined;
  /** When the note on the screen was last edited (`editedAt`). */
  version?: string;
  /** Whether the modal is open */
  isOpen: boolean;
  /** Debounce delay in ms */
  debounceMs?: number;
  /** Callback to persist the note */
  onAutoSave: (input: UpdateNoteInput) => Promise<void>;
}

interface UseAutoSaveReturn {
  /** Current auto-save status */
  status: AutoSaveStatus;
  /** Mark the note as dirty (content changed) — triggers debounced save */
  markDirty: (input: Omit<UpdateNoteInput, 'id'>) => void;
  /** Flush any pending save immediately (e.g. before close) */
  flush: () => Promise<boolean>;
  /** Includes both queued changes and a write awaiting acknowledgement. */
  isDirty: boolean;
  /** Suspend the debounce while confirming a discard. Returns a resume callback. */
  pause: () => () => void;
  /** Reset status back to idle */
  reset: () => void;
}

export function useAutoSave({
  noteId,
  version,
  isOpen,
  debounceMs = 1500,
  onAutoSave,
}: UseAutoSaveOptions): UseAutoSaveReturn {
  const [status, setStatus] = useState<AutoSaveStatus>('idle');
  const [isDirty, setDirty] = useState(false);
  const save = useRef(onAutoSave);
  save.current = onAutoSave;

  type Draft = Omit<UpdateNoteInput, 'id'>;
  const pending = useRef<Draft | null>(null);
  const active = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const session = useRef(0);
  const retryNeeded = useRef(false);
  // The form keeps the text it opened with while the list refreshes underneath,
  // so every save says which version that was.
  const latestVersion = useRef(version);
  latestVersion.current = version;
  const opened = useRef<UpdateNoteInput['opened']>();

  const cancel = useCallback(() => {
    session.current++;
    retryNeeded.current = false;
    clearTimeout(timer.current);
    active.current = null;
    pending.current = null;
  }, []);
  const reset = useCallback(() => {
    cancel();
    setDirty(false);
    setStatus('idle');
  }, [cancel]);

  useEffect(() => {
    reset();
    const editedAt = latestVersion.current;
    opened.current = editedAt ? { editedAt, editorId: crypto.randomUUID() } : undefined;
    return cancel;
  }, [noteId, isOpen, reset, cancel]);

  // A close, Save and the debounce timer must all wait on the same writer.
  // Edits arriving during a request are merged into the next snapshot.
  const flush = useCallback(async (): Promise<boolean> => {
    const token = session.current;
    clearTimeout(timer.current);
    if (active.current) return active.current;
    if (!noteId || !pending.current) return true;

    const write = async () => {
      retryNeeded.current = false;
      setStatus('saving');
      while (pending.current) {
        const draft = pending.current;
        pending.current = null;
        try {
          await save.current({
            ...draft,
            id: noteId,
            ...(opened.current && { opened: opened.current }),
          });
        } catch {
          if (session.current === token) {
            // Preserve newer edits and retry only on the next edit or explicit save.
            pending.current = Object.assign({}, draft, pending.current);
            clearTimeout(timer.current);
            retryNeeded.current = true;
            setStatus('error');
          }
          return false;
        }
        if (session.current !== token) return false;
      }
      setDirty(false);
      setStatus('saved');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setStatus('idle'), 3000);
      return true;
    };
    active.current = write().finally(() => {
      if (session.current === token) active.current = null;
    });
    return active.current;
  }, [noteId]);

  const pause = useCallback(() => {
    clearTimeout(timer.current);
    const token = session.current;
    return () => {
      if (token === session.current && pending.current && !active.current && !retryNeeded.current) {
        timer.current = setTimeout(() => void flush(), debounceMs);
      }
    };
  }, [flush, debounceMs]);

  const markDirty = useCallback(
    (draft: Draft) => {
      if (!isOpen || !noteId) return;
      retryNeeded.current = false;
      pending.current = { ...pending.current, ...draft };
      setDirty(true);
      clearTimeout(timer.current);
      if (!active.current) {
        setStatus('idle');
        timer.current = setTimeout(() => void flush(), debounceMs);
      }
    },
    [isOpen, noteId, debounceMs, flush],
  );

  return useMemo(
    () => ({ status, isDirty, markDirty, flush, reset, pause }),
    [status, isDirty, markDirty, flush, reset, pause],
  );
}
