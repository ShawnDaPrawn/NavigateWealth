/**
 * The form builder's keyboard shortcuts. Moved out of FormBuilder.tsx
 * unchanged, with "?" added to open the shortcuts list. ShortcutsDialog lists
 * them; keep the two in step.
 */
import { useEffect } from 'react';

interface Shortcuts {
  selectedBlockId: string | null;
  onSave: () => void;
  undo: () => void;
  redo: () => void;
  onMove: (id: string, direction: 'up' | 'down') => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onDeselect: () => void;
  onShowShortcuts: () => void;
}

export function useBuilderShortcuts({
  selectedBlockId,
  onSave,
  undo,
  redo,
  onMove,
  onDuplicate,
  onDelete,
  onDeselect,
  onShowShortcuts,
}: Shortcuts) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const tag = target.tagName;
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const isEditing = isInput || target.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      // A shortcut never fires from inside a dialog or menu.
      if (target.closest?.('[role="dialog"], [role="listbox"], [role="menu"]')) return;

      // Ctrl+S — manual save
      if (mod && e.key === 's') {
        e.preventDefault();
        onSave();
        return;
      }

      // Undo / redo, except in a field, where the browser undoes the typing.
      if (mod && !isEditing) {
        if (e.key === 'z' && !e.shiftKey) {
          e.preventDefault();
          undo();
          return;
        }
        if ((e.key === 'z' && e.shiftKey) || e.key === 'Z' || e.key === 'y') {
          e.preventDefault();
          redo();
          return;
        }
      }

      if (isEditing) return;

      if (e.key === '?') {
        e.preventDefault();
        onShowShortcuts();
        return;
      }

      // Block shortcuts need a selected block.
      if (!selectedBlockId) return;

      if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        onMove(selectedBlockId, 'up');
      } else if (e.altKey && e.key === 'ArrowDown') {
        e.preventDefault();
        onMove(selectedBlockId, 'down');
      } else if (mod && e.key === 'd') {
        e.preventDefault();
        onDuplicate(selectedBlockId);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onDelete(selectedBlockId);
      } else if (e.key === 'Escape') {
        onDeselect();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedBlockId,
    onSave,
    undo,
    redo,
    onMove,
    onDuplicate,
    onDelete,
    onDeselect,
    onShowShortcuts,
  ]);
}
