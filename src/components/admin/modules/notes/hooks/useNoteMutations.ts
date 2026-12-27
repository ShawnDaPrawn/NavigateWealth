/**
 * Notes Module — Mutation Hooks
 * Navigate Wealth Admin Dashboard
 *
 * §6 — Mutations invalidate relevant queries and provide user feedback
 *
 * @module notes/hooks/useNoteMutations
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { noteKeys } from './queryKeys';
import { tasksKeys } from '../../../../../utils/queryKeys';
import { NotesAPI } from '../api';
import type { CreateNoteInput, Note, UpdateNoteInput } from '../types';

/**
 * Create a new note
 */
export function useCreateNote() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateNoteInput) => NotesAPI.createNote(input),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: noteKeys.list(variables.personnelId) });
      if (variables.clientId) {
        qc.invalidateQueries({ queryKey: noteKeys.clientNotes(variables.clientId) });
      }
      toast.success('Note created');
    },
    onError: (error: Error) => {
      toast.error('Failed to create note', { description: error.message });
    },
  });
}

/**
 * Update a note
 */
export function useUpdateNote() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateNoteInput) => NotesAPI.updateNote(input),
    onSuccess: (saved) => {
      // A note reopened before the lists return must not open with its old text.
      qc.setQueriesData<unknown>({ queryKey: noteKeys.all }, (held: unknown) =>
        Array.isArray(held) ? held.map((n: Note) => (n.id === saved.id ? saved : n)) : held,
      );
      // One prefix covers detail, personnel and both old and new client lists.
      // Separate invalidations cancelled and restarted the same active requests.
      qc.invalidateQueries({ queryKey: noteKeys.all });
    },
    onError: (error: Error) => {
      // One message, however often autosave tries, and long enough to read.
      toast.error('Failed to update note', {
        id: 'note-not-saved',
        description: error.message,
        duration: 12_000,
      });
    },
  });
}

/**
 * Delete a note
 */
export function useDeleteNote() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (noteId: string) => NotesAPI.deleteNote(noteId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: noteKeys.all });
      toast.success('Note deleted');
    },
    onError: (error: Error) => {
      toast.error('Failed to delete note', { description: error.message });
    },
  });
}

/**
 * Convert a note to a to-do task
 */
export function useConvertNoteToTask(options: { onOpenTask?: (taskId: string) => void } = {}) {
  const qc = useQueryClient();
  const { onOpenTask } = options;

  return useMutation({
    mutationFn: (noteId: string) => NotesAPI.convertToTask(noteId),
    onSuccess: (data?: { taskId?: string }) => {
      qc.invalidateQueries({ queryKey: noteKeys.all });
      qc.invalidateQueries({ queryKey: tasksKeys.all });
      const taskId = data?.taskId;
      toast.success('Note converted to task', {
        description: onOpenTask && taskId ? undefined : 'You can find it in your To-Do board.',
        action:
          onOpenTask && taskId
            ? { label: 'Open task', onClick: () => onOpenTask(taskId) }
            : undefined,
      });
    },
    onError: (error: Error) => {
      toast.error('Failed to convert note', { description: error.message });
    },
  });
}
