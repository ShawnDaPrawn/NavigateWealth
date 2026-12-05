/**
 * LibraryUploadDialog — put your own Markdown into one of Vasco's libraries.
 *
 * Two decisions and a file picker: who may be told this (the library), whether
 * Vasco uses it straight away, and the files. One file becomes one entry,
 * titled by its first heading.
 */

import { useRef, useState } from 'react';
import { FileText, Loader2, Upload, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { Button } from '../../../../ui/button';
import { Switch } from '../../../../ui/switch';
import { cn } from '../../../../ui/utils';
import { VASCO_LIBRARIES, type VascoLibrary } from '../../../../../shared/vasco-libraries';
import { LIBRARY_UPLOAD_ACCEPT, LIBRARY_UPLOAD_MAX_FILES } from '../constants';
import { plural } from '../format';
import type { LibraryUploadInput } from '../hooks';

interface LibraryUploadDialogProps {
  open: boolean;
  /** The library the Knowledge tab is showing, offered as the starting choice. */
  initialLibrary: VascoLibrary;
  onClose: () => void;
  onUpload: (input: LibraryUploadInput) => void;
  isUploading: boolean;
  progress: { done: number; total: number } | null;
}

const ACCEPTED = /\.(md|markdown|txt)$/i;

export function LibraryUploadDialog({
  open,
  initialLibrary,
  onClose,
  onUpload,
  isUploading,
  progress,
}: LibraryUploadDialogProps) {
  const [library, setLibrary] = useState<VascoLibrary>(initialLibrary);
  const [makeLive, setMakeLive] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const addFiles = (picked: FileList | null) => {
    if (!picked) return;
    const incoming = Array.from(picked);
    const accepted = incoming.filter((file) => ACCEPTED.test(file.name));
    const known = new Set(files.map((file) => file.name));
    const next = [...files, ...accepted.filter((file) => !known.has(file.name))];

    if (accepted.length < incoming.length) {
      setProblem('Only Markdown (.md) and plain text (.txt) files can be uploaded here.');
    } else if (next.length > LIBRARY_UPLOAD_MAX_FILES) {
      setProblem(`Upload up to ${LIBRARY_UPLOAD_MAX_FILES} files at a time.`);
    } else {
      setProblem(null);
    }
    setFiles(next.slice(0, LIBRARY_UPLOAD_MAX_FILES));
    if (inputRef.current) inputRef.current.value = '';
  };

  const chosen = VASCO_LIBRARIES.find((entry) => entry.id === library) ?? VASCO_LIBRARIES[0];

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !isUploading && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Upload your own material</DialogTitle>
          <DialogDescription>
            Markdown files become knowledge Vasco can quote. Each file is one entry, titled by its
            first heading.
          </DialogDescription>
        </DialogHeader>

        <fieldset className="space-y-2" disabled={isUploading}>
          <legend className="text-sm font-medium text-gray-900">Who may be told this?</legend>
          <div role="radiogroup" aria-label="Library" className="grid gap-2">
            {VASCO_LIBRARIES.map((entry) => {
              const selected = entry.id === library;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setLibrary(entry.id)}
                  className={cn(
                    'rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400',
                    selected
                      ? 'border-purple-300 bg-purple-50'
                      : 'border-gray-200 bg-white hover:bg-gray-50',
                  )}
                >
                  <span className="block text-sm font-medium text-gray-900">
                    {entry.name}
                    <span className="ml-2 text-xs font-normal text-gray-500">{entry.audience}</span>
                  </span>
                  <span className="block text-xs text-gray-500">{entry.description}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="space-y-2">
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={LIBRARY_UPLOAD_ACCEPT}
            className="sr-only"
            aria-label="Markdown files"
            onChange={(event) => addFiles(event.target.files)}
            disabled={isUploading}
          />
          <Button
            type="button"
            variant="outline"
            className="w-full gap-2"
            onClick={() => inputRef.current?.click()}
            disabled={isUploading}
          >
            <FileText className="h-4 w-4" />
            {files.length === 0 ? 'Choose Markdown files' : 'Add more files'}
          </Button>
          {problem && (
            <p className="text-xs text-amber-700" role="alert">
              {problem}
            </p>
          )}
          {files.length > 0 && (
            <ul className="max-h-40 space-y-1 overflow-y-auto" aria-label="Files to upload">
              {files.map((file) => (
                <li
                  key={file.name}
                  className="flex items-center gap-2 rounded-md bg-gray-50 px-2.5 py-1.5 text-xs text-gray-700"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => setFiles(files.filter((other) => other !== file))}
                    disabled={isUploading}
                    aria-label={`Remove ${file.name}`}
                    className="rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2.5">
          <span>
            <span className="block text-sm font-medium text-gray-900">Use it straight away</span>
            <span className="block text-xs text-gray-500">
              {makeLive
                ? `Vasco can quote it as soon as it is saved (${chosen.audience.toLowerCase()}).`
                : 'Saved as drafts. Nothing reaches Vasco until you switch each one to Live.'}
            </span>
          </span>
          <Switch
            checked={makeLive}
            onCheckedChange={setMakeLive}
            disabled={isUploading}
            aria-label="Use it straight away"
          />
        </label>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isUploading}>
            Cancel
          </Button>
          <Button
            type="button"
            className="gap-2 bg-purple-600 hover:bg-purple-700"
            disabled={files.length === 0 || isUploading}
            onClick={() => onUpload({ files, library, status: makeLive ? 'active' : 'draft' })}
          >
            {isUploading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            {isUploading && progress
              ? `Saving ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
              : files.length === 0
                ? 'Upload'
                : `Upload ${plural(files.length, 'file')} to ${chosen.name}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
