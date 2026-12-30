/**
 * Knowledge Base — React Query Hooks (Phase 2)
 *
 * CRUD hooks for KB entries with optimistic cache invalidation.
 * Every write also invalidates the knowledge index status, because the server
 * syncs the entry into Vasco's index as part of the write.
 *
 * Guidelines: §6, §11.2
 */

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { aiManagementKeys } from './queryKeys';
import { kbApi } from '../api';
import { QUERY_STALE_TIME } from '../constants';
import type { CreateKBEntryInput, KBEntryStatus, KBSaveResult, UpdateKBEntryInput } from '../types';
import { toast } from 'sonner';
import { fileText } from '../../../../../shared/formatting/fileText';
import { getErrorMessage } from '../../../../../utils/errorUtils';
import { splitIntoParts } from '../extractDocumentText';
import { entriesForDocument, parseMarkdownDocument } from '../markdownImport';
import { VASCO_LIBRARIES, type VascoLibrary } from '../../../../../shared/vasco-libraries';

// ============================================================================
// READ — Entries List & Stats
// ============================================================================

export function useKBEntries() {
  return useQuery({
    queryKey: aiManagementKeys.kbEntries(),
    queryFn: () => kbApi.getAll(),
    staleTime: QUERY_STALE_TIME,
  });
}

export function useKBStats() {
  return useQuery({
    queryKey: aiManagementKeys.kbStats(),
    queryFn: () => kbApi.getStats(),
    staleTime: QUERY_STALE_TIME,
  });
}

export function useKBEntry(id: string) {
  return useQuery({
    queryKey: aiManagementKeys.kbEntry(id),
    queryFn: () => kbApi.getEntry(id),
    staleTime: QUERY_STALE_TIME,
    enabled: !!id,
  });
}

// ============================================================================
// WRITE — Create, Update, Delete
// ============================================================================

/**
 * Tell the admin what actually happened to Vasco, not just to the database.
 * A live entry that failed to index is a real problem (the entry exists but
 * Vasco cannot see it) and is reported as an error, with the entry kept.
 */
export function announceSave(result: KBSaveResult, verb: 'created' | 'updated'): void {
  const title = `"${result.entry.title}"`;
  const status = result.entry.status;

  if (status !== 'active') {
    const where = status === 'archived' ? 'archived' : 'saved as a draft';
    toast.success(`${title} ${where} — Vasco will not use it`);
    return;
  }

  if (result.index && !result.index.indexed) {
    toast.error(
      `${title} ${verb}, but could not be added to Vasco's knowledge${
        result.index.error ? `: ${result.index.error}` : ''
      }. Use "Rebuild index" on the Knowledge tab to retry.`,
    );
    return;
  }

  toast.success(`${title} is live — Vasco can use it now`);
}

export function useCreateKBEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateKBEntryInput) => kbApi.create(input),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbEntries() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbStats() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.ragIndex() });
      announceSave(result, 'created');
    },
    onError: (error) => {
      // A linked page that cannot be fetched comes back with a reason worth reading.
      toast.error(`Could not create the entry: ${getErrorMessage(error)}`);
    },
  });
}

export function useUpdateKBEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateKBEntryInput }) =>
      kbApi.update(id, input),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbEntries() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbStats() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbEntry(result.entry.id) });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.ragIndex() });
      announceSave(result, 'updated');
    },
    onError: (error) => {
      toast.error(`Could not save the entry: ${getErrorMessage(error)}`);
    },
  });
}

export function useDeleteKBEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => kbApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbEntries() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbStats() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.ragIndex() });
      toast.success('Entry deleted');
    },
    onError: () => {
      toast.error('Failed to delete knowledge base entry');
    },
  });
}

/**
 * Re-fetch a linked web page now. A failed fetch is not an exception: the
 * previous copy stays in use and the reason is shown.
 */
export function useRefreshKBLink() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => kbApi.refresh(id),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbEntries() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbEntry(result.entry.id) });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.ragIndex() });
      const title = `"${result.entry.title}"`;
      if (!result.refresh.ok) {
        const reason = (result.refresh.error ?? 'unknown error').replace(/\.$/, '');
        toast.error(
          `${title} could not be refreshed: ${reason}. The previous copy is still in use.`,
        );
      } else if (result.index && !result.index.indexed) {
        toast.error(
          `${title} was fetched, but the assistants could not be given the new text${
            result.index.error ? `: ${result.index.error}` : ''
          }. They still use the previous copy; it will be retried tomorrow, or use "Rebuild index" now.`,
        );
      } else if (result.refresh.changed) {
        toast.success(`${title} refreshed — the page had changed and the new text is in use`);
      } else {
        toast.success(`${title} refreshed — no changes since the last fetch`);
      }
    },
    onError: (error) => {
      toast.error(`Could not refresh the page: ${getErrorMessage(error)}`);
    },
  });
}

/**
 * Save a document longer than one entry holds (a whole handbook) as numbered
 * parts — "Title (part 2 of 5)" — one request each, so each part is indexed
 * within its own request's budget. A part that fails stops the run; the parts
 * saved before it are kept and the message says how many.
 */
export function useCreateKBEntryInParts() {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const mutation = useMutation({
    mutationFn: async (input: CreateKBEntryInput) => {
      const parts = splitIntoParts(input.content);
      let saved = 0;
      let notIndexed = 0;
      setProgress({ done: 0, total: parts.length });
      try {
        for (const [i, content] of parts.entries()) {
          const result = await kbApi.create({
            ...input,
            title: `${input.title} (part ${i + 1} of ${parts.length})`,
            content,
          });
          saved++;
          if (result.entry.status === 'active' && result.index && !result.index.indexed) {
            notIndexed++;
          }
          setProgress({ done: saved, total: parts.length });
        }
      } catch (error) {
        throw new Error(
          `Saved ${saved} of ${parts.length} parts, then failed: ${getErrorMessage(error)}`,
          { cause: error },
        );
      }
      return { title: input.title, parts: parts.length, notIndexed };
    },
    onSuccess: ({ title, parts, notIndexed }) => {
      if (notIndexed > 0) {
        toast.error(
          `Saved "${title}" as ${parts} parts, but ${notIndexed} could not be added to the assistants' knowledge. Use "Rebuild index" to retry.`,
        );
      } else {
        toast.success(`Saved "${title}" as ${parts} parts`);
      }
    },
    onError: (error) => {
      toast.error(getErrorMessage(error));
    },
    onSettled: () => {
      setProgress(null);
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbEntries() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbStats() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.ragIndex() });
    },
  });

  return Object.assign(mutation, { progress });
}

// ============================================================================
// UPLOAD — your own Markdown, into a library
// ============================================================================

export interface LibraryUploadInput {
  files: File[];
  library: VascoLibrary;
  status: KBEntryStatus;
}

export interface LibraryUploadResult {
  library: VascoLibrary;
  status: KBEntryStatus;
  /** Documents saved in full. */
  saved: string[];
  /** Documents that could not be read or saved, with the reason. */
  failed: Array<{ fileName: string; reason: string }>;
  /** Live entries that were saved but could not be added to the index. */
  notIndexed: number;
}

/**
 * Upload Markdown files into one of the three libraries: one entry per file,
 * saved one at a time so each is indexed within its own request. A file that
 * fails does not stop the rest; the result says which, and why.
 */
export function useUploadToLibrary() {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const mutation = useMutation({
    mutationFn: async ({
      files,
      library,
      status,
    }: LibraryUploadInput): Promise<LibraryUploadResult> => {
      const result: LibraryUploadResult = { library, status, saved: [], failed: [], notIndexed: 0 };
      setProgress({ done: 0, total: files.length });

      for (const [index, file] of files.entries()) {
        try {
          const document = parseMarkdownDocument(file.name, await fileText(file));
          if (document.content.length < 20) throw new Error('The file has no text in it');
          for (const entry of entriesForDocument(document, library, status)) {
            const saved = await kbApi.create(entry);
            if (saved.entry.status === 'active' && saved.index && !saved.index.indexed) {
              result.notIndexed++;
            }
          }
          result.saved.push(document.title);
        } catch (error) {
          result.failed.push({ fileName: file.name, reason: getErrorMessage(error) });
        }
        setProgress({ done: index + 1, total: files.length });
      }
      return result;
    },
    onSuccess: (result) => {
      const libraryName =
        VASCO_LIBRARIES.find((library) => library.id === result.library)?.name ?? 'the';
      const count = result.saved.length;
      if (count > 0) {
        const documents = `${count} ${count === 1 ? 'document' : 'documents'}`;
        toast.success(
          result.status === 'active'
            ? `${documents} added to the ${libraryName} library — Vasco can use ${count === 1 ? 'it' : 'them'} now`
            : `${documents} saved to the ${libraryName} library as ${count === 1 ? 'a draft' : 'drafts'}`,
        );
      }
      if (result.notIndexed > 0) {
        toast.error(
          `${result.notIndexed} saved ${result.notIndexed === 1 ? 'entry' : 'entries'} could not be added to Vasco's knowledge. Use "Rebuild index" to retry.`,
        );
      }
      for (const failure of result.failed) {
        toast.error(`"${failure.fileName}" was not added: ${failure.reason}`);
      }
    },
    onError: (error) => {
      toast.error(`The upload stopped: ${getErrorMessage(error)}`);
    },
    onSettled: () => {
      setProgress(null);
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbEntries() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.kbStats() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.ragIndex() });
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.surfaces() });
    },
  });

  return Object.assign(mutation, { progress });
}
