/**
 * NoteEditorModal — Full note editor with auto-save and AI summarisation
 *
 * §7 — Presentation + local UI state only
 * §8 — Design System components
 * §8.4 — Figma Make platform constraints respected
 *
 * Features:
 *   - Debounced auto-save (1.5s) for existing notes with status indicator
 *   - Write / Summarise toggle (AI-powered summarisation replaces markdown preview)
 *   - Cmd+S explicit save shortcut
 *   - Colour picker, tags, client linking
 *   - Convert-to-task and delete actions
 */

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import type { Note, NoteColor, CreateNoteInput, UpdateNoteInput } from '../types';
import type { CustomColourLabels } from '../types';
import { NOTE_COLOR_CONFIG, NOTE_COLORS } from '../constants';
import { getColourTooltipLabel } from '../hooks/useColourLabels';
import {
  UnsavedChangesDialog,
  useOptionalUnsavedChangesRegistry,
  useUnsavedChangesGuard,
} from '../../../../shared/unsaved-changes';
import { useAutoSave } from '../hooks/useAutoSave';
import { useSummariseNote } from '../hooks/useSummariseNote';
import { MarkdownPreview } from './MarkdownPreview';
import { Dialog, DialogContent, DialogTitle } from '../../../../ui/dialog';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Textarea } from '../../../../ui/textarea';
import { Badge } from '../../../../ui/badge';
import { Separator } from '../../../../ui/separator';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../../../ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { Label } from '../../../../ui/label';
import { DsButton, FormErrorBanner, useConfirm } from '../../../layout/page';
import { BackLink } from '../../../layout/page/FilterControls';
import { cn } from '../../../../ui/utils';
import {
  Save,
  ListTodo,
  CheckCircle2,
  Trash2,
  Loader2,
  Pencil,
  PenLine,
  Sparkles,
  RotateCcw,
  FileText,
  AlertCircle,
  MoreHorizontal,
} from 'lucide-react';
import { VoiceRecorderButton } from './VoiceRecorderButton';

// ============================================================================
// TYPES
// ============================================================================

interface ClientOption {
  id: string;
  name: string;
}

const parseTags = (value: string) =>
  value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

type EditorMode = 'write' | 'summarise';

interface NoteEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  note?: Note | null;
  personnelId: string;
  personnelName: string;
  /** Pre-selected client when creating from client drawer */
  defaultClientId?: string | null;
  defaultClientName?: string | null;
  /** Available clients for linking */
  clients?: ClientOption[];
  onSave: (input: CreateNoteInput | UpdateNoteInput) => Promise<void>;
  /** Silent auto-save (no toast, no close) */
  onAutoSave?: (input: UpdateNoteInput) => Promise<void>;
  onDelete?: (noteId: string) => void;
  onConvertToTask?: (noteId: string) => void;
  /** Custom colour labels for tooltip display */
  customColourLabels?: CustomColourLabels;
  /**
   * 'dialog' (default) for editors opened over another page; 'page' for the
   * Notes module, where a note is a page of its own (design system).
   */
  variant?: 'dialog' | 'page';
  /** Page variant: where "Back to …" goes. */
  backLabel?: string;
  /** Page variant: Pin / Unpin under ⋯. */
  onTogglePin?: (note: Note) => void;
  /** Page variant: Archive / Unarchive under ⋯. */
  onToggleArchive?: (note: Note) => void;
}

// ============================================================================
// AUTO-SAVE STATUS INDICATOR
// ============================================================================
import { AutoSaveIndicator, MarkdownHelpTooltip } from './noteEditorChrome';
import { NoteEditorMetadata } from './NoteEditorMetadata';

export function NoteEditorModal({
  isOpen,
  onClose,
  note,
  personnelId,
  personnelName,
  defaultClientId,
  defaultClientName,
  clients = [],
  onSave,
  onAutoSave,
  onDelete,
  onConvertToTask,
  customColourLabels = {},
  variant = 'dialog',
  backLabel = 'notes',
  onTogglePin,
  onToggleArchive,
}: NoteEditorModalProps) {
  const isEditing = !!note;
  const isPage = variant === 'page';
  const { confirm, confirmDialog } = useConfirm();
  const [titleError, setTitleError] = useState<string | null>(null);

  // ── Form state ──────────────────────────────────────────────────────────
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [color, setColor] = useState<NoteColor>('default');
  const [tagsInput, setTagsInput] = useState('');
  const [clientId, setClientId] = useState<string | null>(null);
  const [clientName, setClientName] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [manualDirty, setManualDirty] = useState(false);
  const saving = useRef(false);
  const [isTitleEditing, setIsTitleEditing] = useState(false);
  const [editorMode, setEditorMode] = useState<EditorMode>('write');
  const [clientPickerOpen, setClientPickerOpen] = useState(false);

  // ── Summary state ────────────────────────────────────────────────────────
  const [localSummary, setLocalSummary] = useState<string | null>(null);
  const summariseMutation = useSummariseNote();

  const bodyRevision = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // ── Auto-save ───────────────────────────────────────────────────────────
  const autoSave = useAutoSave({
    noteId: note?.id,
    version: note?.editedAt ?? note?.updatedAt,
    isOpen,
    onAutoSave: onAutoSave || (async () => {}),
  });

  const draft = useCallback(
    () => ({
      title: title.trim(),
      content,
      color,
      tags: parseTags(tagsInput),
      clientId,
      clientName,
    }),
    [title, content, color, tagsInput, clientId, clientName],
  );

  // State setters don't update the current render's values. Always include the
  // new field in the snapshot, even when the next click immediately closes it.
  const changed = useCallback(
    (patch: Omit<UpdateNoteInput, 'id'>) => {
      const next = { ...draft(), ...patch };
      const manual = !note || !onAutoSave || !next.title;
      setManualDirty(manual);
      if (!manual) autoSave.markDirty(next);
    },
    [draft, note, onAutoSave, autoSave],
  );

  // ── Reset form when opening ─────────────────────────────────────────────
  // Load the form when a different note opens, not every time the same note
  // is refreshed (pin, archive, a list refetch): that would replace an
  // unsaved draft with the older server copy.
  const defaults = useRef({ defaultClientId, defaultClientName });
  defaults.current = { defaultClientId, defaultClientName };
  const latestNote = useRef(note);
  latestNote.current = note;
  const noteId = note?.id ?? null;
  useEffect(() => {
    if (!isOpen) return;

    const note = latestNote.current;
    if (note) {
      setTitle(note.title);
      setContent(note.content);
      setColor(note.color);
      setTagsInput(note.tags.join(', '));
      setClientId(note.clientId || null);
      setClientName(note.clientName || null);
      setIsTitleEditing(false);
      setLocalSummary(note.summary || null);
    } else {
      setTitle('');
      setContent('');
      setColor('default');
      setTagsInput('');
      setClientId(defaults.current.defaultClientId || null);
      setClientName(defaults.current.defaultClientName || null);
      setIsTitleEditing(false);
      setLocalSummary(null);
    }
    bodyRevision.current++;
    setEditorMode('write');
    setTitleError(null);
    setManualDirty(false);
  }, [noteId, isOpen]);

  const saveDraft = useCallback(async (): Promise<boolean> => {
    if (saving.current) return false;
    if (!title.trim()) {
      setTitleError('Give the note a title');
      setIsTitleEditing(true);
      document.getElementById('note-title')?.focus();
      return false;
    }
    saving.current = true;
    setIsSaving(true);
    setTitleError(null);
    try {
      // Both parents persist edits with the same mutation. Don't submit it
      // a second time after a successful autosave.
      if (note && onAutoSave) return await autoSave.flush();
      const data = draft();
      await onSave(note ? { ...data, id: note.id } : { ...data, personnelId, personnelName });
      setManualDirty(false);
      return true;
    } catch {
      // The mutation reports the error. Leave the draft open for retry.
      return false;
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }, [title, note, onAutoSave, autoSave, draft, onSave, personnelId, personnelName]);

  const dirty = isOpen && (manualDirty || autoSave.isDirty || isSaving);
  const registry = useOptionalUnsavedChangesRegistry();
  const { dialogProps, tryAction, markResolved } = useUnsavedChangesGuard({
    isDirty: dirty,
    onSave: saveDraft,
    onDiscard: () => {
      autoSave.reset();
      setManualDirty(false);
    },
    message: 'You have unsaved changes to this note. Save before leaving?',
  });
  useEffect(() => {
    if (!registry || !dirty) return;
    const id = 'note-editor';
    registry.register({ id, isDirty: true, tryAction });
    return () => registry.unregister(id);
  }, [registry, dirty, tryAction]);

  const { pause } = autoSave;
  useEffect(() => {
    if (dialogProps.open) return pause();
  }, [dialogProps.open, pause]);

  const close = useCallback(() => {
    markResolved();
    onClose();
  }, [markResolved, onClose]);

  // Actions that read the server copy must stop when the write fails.
  const afterSave = useCallback(
    async (action: () => void) => {
      if (!saving.current && (!dirty || (await saveDraft()))) action();
    },
    [dirty, saveDraft],
  );

  const handleClose = () => {
    if (saving.current) return;
    if (manualDirty) tryAction(close);
    else void afterSave(close);
  };

  const handleSave = useCallback(async () => {
    if (await saveDraft()) close();
  }, [close, saveDraft]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 's') {
        event.preventDefault();
        if (!dialogProps.open) void handleSave();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, handleSave, dialogProps.open]);

  const handleSummarise = () => {
    if (!note || !content.trim()) return;
    const revision = bodyRevision.current;
    void afterSave(() => {
      summariseMutation.mutate(note.id, {
        onSuccess: (data) => {
          if (latestNote.current?.id === note.id && revision === bodyRevision.current)
            setLocalSummary(data.summary);
        },
      });
    });
  };
  const handleClearSummary = () => {
    setLocalSummary(null);
    changed({ summary: null });
  };

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (titleError && val.trim()) setTitleError(null);
    changed({ title: val.trim() });
  };

  const handleContentChange = useCallback(
    (val: string) => {
      bodyRevision.current++;
      setContent(val);
      setLocalSummary(null);
      changed({ content: val, summary: null });
    },
    [changed],
  );

  const handleColorChange = (next: NoteColor) => {
    setColor(next);
    changed({ color: next });
  };
  const handleTagsChange = (value: string) => {
    setTagsInput(value);
    changed({ tags: parseTags(value) });
  };
  const handleClientChange = (val: string) => {
    const client = clients.find((candidate) => candidate.id === val);
    if (!client && val !== '__none__') return;
    const next = { clientId: client?.id ?? null, clientName: client?.name ?? null };
    setClientId(next.clientId);
    setClientName(next.clientName);
    changed(next);
  };

  // ── Delete (asks first) ─────────────────────────────────────────────────
  const handleDelete = useCallback(async () => {
    if (!note || !onDelete) return;
    const ok = await confirm({
      title: 'Delete note',
      description: `Delete “${note.title || 'Untitled note'}”? This action cannot be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    if (saving.current) return;
    // A save may have started while the confirmation was open.
    if (!(await autoSave.flush())) return;
    autoSave.reset();
    onDelete(note.id);
    close();
  }, [note, onDelete, confirm, autoSave, close]);

  // ── Derived ─────────────────────────────────────────────────────────────
  const colorCfg = NOTE_COLOR_CONFIG[color];
  const isConverted = isEditing && !!note?.convertedToTaskId;

  // Word & character count
  const wordCount = useMemo(() => {
    if (!content.trim()) return 0;
    return content.trim().split(/\s+/).length;
  }, [content]);

  // ── Voice transcription insert handler ──────────────────────────────────
  const handleTranscriptionInsert = useCallback(
    (text: string) => {
      // Append transcribed text to content, with spacing
      const separator = content.trim() ? '\n\n' : '';
      const newContent = content + separator + text;
      handleContentChange(newContent);
      // Switch to write mode so user can see the inserted text
      setEditorMode('write');
    },
    [content, handleContentChange],
  );

  // Determine if summarise is available (need saved note + content)
  const canSummarise = isEditing && !!content.trim();
  const isSummarising = summariseMutation.isPending;

  if (!isOpen) return null;

  const editorToolbar = (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <div className="flex items-center rounded-md border border-gray-200 bg-white/80">
          <button
            type="button"
            onClick={() => setEditorMode('write')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-l-md transition-colors ${
              editorMode === 'write'
                ? 'bg-purple-100 text-purple-700'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
            }`}
          >
            <PenLine className="h-3.5 w-3.5" />
            Write
          </button>
          <button
            type="button"
            onClick={() => setEditorMode('summarise')}
            disabled={!isEditing}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-r-md transition-colors ${
              editorMode === 'summarise'
                ? 'bg-purple-100 text-purple-700'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
            } ${!isEditing ? 'opacity-40 cursor-not-allowed' : ''}`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Summarise
          </button>
        </div>
        {editorMode === 'write' && (
          <VoiceRecorderButton onInsertText={handleTranscriptionInsert} disabled={isSaving} />
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-gray-400">
          {wordCount} {wordCount === 1 ? 'word' : 'words'}
        </span>
        <MarkdownHelpTooltip />
      </div>
    </div>
  );

  const contentArea = (
    <div className="flex-1">
      {editorMode === 'write' ? (
        <Textarea
          aria-label="Note"
          ref={textareaRef}
          value={content}
          onChange={(e) => handleContentChange(e.target.value)}
          placeholder={
            'Write your note here...\n\nSupports **bold**, *italic*, # headings, - lists, - [ ] checklists, `code`, > quotes, and [links](url).'
          }
          className="min-h-[280px] resize-y text-sm leading-relaxed border border-gray-200 rounded-lg bg-white/60 p-4 focus-visible:ring-1 focus-visible:ring-purple-300 placeholder:text-gray-400"
        />
      ) : (
        /* ── Summarise panel ─────────────────────────────────── */
        <div className="min-h-[280px] border border-gray-200 rounded-lg bg-white/60 overflow-hidden">
          {/* Summarise toolbar */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-100 bg-gray-50/50">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-purple-500" />
              <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">
                AI Summary
              </span>
              {localSummary && (
                <Badge
                  variant="secondary"
                  className="text-[10px] px-1.5 py-0 bg-green-100 text-green-700 border-green-200"
                >
                  <CheckCircle2 className="h-3 w-3 mr-0.5" /> Generated
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {localSummary && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleClearSummary}
                        className="h-7 px-2 text-xs text-gray-500 hover:text-red-600"
                      >
                        <Trash2 className="h-3 w-3 mr-1" />
                        Clear
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="text-xs">
                      Remove the AI summary
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSummarise}
                disabled={!canSummarise || isSummarising}
                className="h-7 px-3 text-xs border-purple-200 text-purple-700 hover:bg-purple-50 disabled:opacity-50"
              >
                {isSummarising ? (
                  <div className="contents">
                    <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                    Summarising
                  </div>
                ) : localSummary ? (
                  <div className="contents">
                    <RotateCcw className="h-3 w-3 mr-1.5" />
                    Re-summarise
                  </div>
                ) : (
                  <div className="contents">
                    <Sparkles className="h-3 w-3 mr-1.5" />
                    Generate Summary
                  </div>
                )}
              </Button>
            </div>
          </div>

          {/* Summary content area */}
          <div className="p-4">
            {isSummarising ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="relative mb-4">
                  <Sparkles className="h-8 w-8 text-purple-400 animate-pulse" />
                </div>
                <p className="text-sm font-medium text-gray-700 mb-1">Summarising your note...</p>
                <p className="text-xs text-gray-400">
                  AI is organising and structuring your content
                </p>
              </div>
            ) : localSummary ? (
              <div>
                <MarkdownPreview content={localSummary} />
                <div className="mt-4 pt-3 border-t border-gray-100">
                  <div className="flex items-start gap-2 text-[11px] text-gray-400">
                    <FileText className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <p>
                      This summary will be used when converting to a task. If you edit the note
                      content, the summary will be cleared and can be regenerated.
                    </p>
                  </div>
                </div>
              </div>
            ) : !content.trim() ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <AlertCircle className="h-8 w-8 text-gray-300 mb-3" />
                <p className="text-sm font-medium text-gray-500 mb-1">No content to summarise</p>
                <p className="text-xs text-gray-400">
                  Switch to Write mode and add some content first
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <Sparkles className="h-8 w-8 text-purple-300 mb-3" />
                <p className="text-sm font-medium text-gray-700 mb-1">Ready to summarise</p>
                <p className="text-xs text-gray-400 mb-4 max-w-sm">
                  AI will organise your note into a structured summary with key points, action
                  items, and follow-ups — perfect for converting to tasks.
                </p>
                <Button
                  type="button"
                  onClick={handleSummarise}
                  disabled={isSummarising}
                  className="bg-purple-600 hover:bg-purple-700 text-white text-sm px-4"
                >
                  <Sparkles className="h-4 w-4 mr-2" />
                  Generate Summary
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  const metadataBlock = (
    <NoteEditorMetadata
      tagsInput={tagsInput}
      handleTagsChange={handleTagsChange}
      clientId={clientId}
      clientName={clientName}
      clients={clients}
      clientPickerOpen={clientPickerOpen}
      setClientPickerOpen={setClientPickerOpen}
      handleClientChange={handleClientChange}
      editorMode={editorMode}
      setEditorMode={setEditorMode}
      localSummary={localSummary}
      isConverted={isConverted}
    />
  );

  const colourName = (c: NoteColor) => getColourTooltipLabel(c, customColourLabels);

  if (isPage) {
    const isPinned = !!note?.isPinned;
    const isArchived = !!note?.isArchived;
    const showMenu = isEditing && !!(onTogglePin || onToggleArchive || onDelete);
    return (
      <div className="ds-page" aria-busy={isSaving}>
        <BackLink label={`Back to ${backLabel}`} onClick={() => void handleClose()} />
        <div className="ds-ph">
          <div className="min-w-0">
            <h1 className="break-words">
              {isEditing ? note?.title || 'Untitled note' : 'New note'}
            </h1>
            <div className="ds-meta mt-1 flex flex-wrap items-center gap-3">
              <span>
                Note{isPinned ? ' · Pinned' : ''}
                {isArchived ? ' · Archived' : ''}
              </span>
              <AutoSaveIndicator status={autoSave.status} />
            </div>
          </div>
          <div className="ds-ph-actions">
            {isEditing && !isConverted && onConvertToTask && (
              <DsButton
                onClick={() => {
                  void afterSave(() => {
                    onConvertToTask(note!.id);
                    close();
                  });
                }}
                title={
                  localSummary
                    ? 'Task description will use the AI summary'
                    : 'Task description will use the note content'
                }
              >
                Convert to task
              </DsButton>
            )}
            <DsButton disabled={isSaving} onClick={() => tryAction(close)}>
              Cancel
            </DsButton>
            {showMenu && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <DsButton variant="ghost" aria-label="More note actions">
                    <MoreHorizontal aria-hidden="true" />
                  </DsButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {onTogglePin && (
                    <DropdownMenuItem onSelect={() => void afterSave(() => onTogglePin(note!))}>
                      {isPinned ? 'Unpin' : 'Pin'}
                    </DropdownMenuItem>
                  )}
                  {onToggleArchive && (
                    <DropdownMenuItem
                      onSelect={() => {
                        void afterSave(() => {
                          onToggleArchive(note!);
                          close();
                        });
                      }}
                    >
                      {isArchived ? 'Unarchive' : 'Archive'}
                    </DropdownMenuItem>
                  )}
                  {onDelete && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() => void handleDelete()}
                        className="text-red-600 focus:bg-red-50 focus:text-red-700"
                      >
                        Delete
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <DsButton variant="primary" onClick={() => void handleSave()} disabled={isSaving}>
              {isSaving ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden="true" /> Saving
                </>
              ) : isEditing ? (
                'Save changes'
              ) : (
                'Create note'
              )}
            </DsButton>
          </div>
        </div>

        <fieldset
          disabled={isSaving}
          className="ds-card ds-card-b flex min-w-0 max-w-[880px] flex-col gap-4"
        >
          {titleError && (
            <FormErrorBanner count={1} action={isEditing ? 'save the note' : 'create the note'} />
          )}
          <div className="space-y-1.5">
            <Label htmlFor="note-title">
              Title <span className="text-red-600">*</span>
            </Label>
            <Input
              id="note-title"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              autoFocus={!isEditing}
              placeholder="Note title"
              aria-invalid={!!titleError}
              aria-describedby={titleError ? 'note-title-error' : undefined}
              className="bg-white"
            />
            {titleError && (
              <p id="note-title-error" className="text-xs text-red-600">
                {titleError}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label>Note</Label>
            {editorToolbar}
            {contentArea}
          </div>

          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium text-nw-ink">Colour</legend>
            <div
              role="radiogroup"
              aria-label="Colour"
              className="inline-flex w-fit flex-wrap items-center gap-0.5 rounded-[10px] bg-gray-100 p-1"
            >
              {NOTE_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  onClick={() => handleColorChange(c)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium whitespace-nowrap transition-colors',
                    color === c
                      ? 'bg-white text-nw-ink shadow-sm'
                      : 'text-nw-text-2 hover:text-nw-ink',
                  )}
                >
                  <span
                    className={cn('h-3 w-3 rounded-full', NOTE_COLOR_CONFIG[c].dot)}
                    aria-hidden="true"
                  />
                  {colourName(c)}
                </button>
              ))}
            </div>
          </fieldset>

          {metadataBlock}

          {isEditing && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ddd3f3] bg-[#f4f1fb] px-4 py-3">
              <p className="text-sm text-nw-text-2">
                <span className="font-medium text-nw-ink">AI summary</span> ·{' '}
                {localSummary ? 'generated' : 'not generated yet'}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canSummarise || isSummarising}
                onClick={() => {
                  setEditorMode('summarise');
                  void handleSummarise();
                }}
              >
                {isSummarising ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Summarising
                  </>
                ) : localSummary ? (
                  'Re-summarise'
                ) : (
                  'Generate summary'
                )}
              </Button>
            </div>
          )}
        </fieldset>
        <UnsavedChangesDialog {...dialogProps} isSaving={dialogProps.isSaving || isSaving} />
        {confirmDialog}
      </div>
    );
  }

  return (
    <div className="contents">
      <Dialog
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) handleClose();
        }}
      >
        <DialogContent
          className={`max-w-3xl h-[85vh] p-0 gap-0 overflow-hidden flex flex-col ${colorCfg.bg}`}
        >
          {/* ── Header ─────────────────────────────────────────────────── */}
          {/* pr-12 keeps the colour swatches clear of the dialog's built-in
              close button (absolute top-4 right-4) */}
          <div
            className={`pl-6 pr-12 py-4 border-b flex items-center justify-between shrink-0 ${colorCfg.headerBg} ${colorCfg.border}`}
          >
            <div className="flex items-center gap-3">
              <DialogTitle className="text-lg font-bold text-gray-900">
                {isEditing ? 'Edit Note' : 'New Note'}
              </DialogTitle>
              <AutoSaveIndicator status={autoSave.status} />
            </div>
            <div className="flex items-center gap-3">
              {/* Colour picker */}
              <div className="flex items-center gap-1">
                {NOTE_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => handleColorChange(c)}
                    className={`w-5 h-5 rounded-full border-2 transition-all ${NOTE_COLOR_CONFIG[c].dot} ${
                      color === c
                        ? 'border-gray-800 scale-125'
                        : 'border-transparent hover:scale-110'
                    }`}
                    title={getColourTooltipLabel(c, customColourLabels)}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* ── Body ───────────────────────────────────────────────────── */}
          <fieldset disabled={isSaving} className="min-w-0 flex-1 overflow-y-auto p-6 space-y-4">
            {/* Title */}
            <div>
              {isEditing && !isTitleEditing ? (
                <div
                  className="group flex items-center gap-2 cursor-pointer rounded-md px-3 py-2 -ml-3 hover:bg-black/5 transition-colors min-h-[44px]"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setIsTitleEditing(true);
                    }
                  }}
                  onClick={() => setIsTitleEditing(true)}
                  title="Click to edit title"
                >
                  <h2 className="text-xl font-bold text-gray-900 truncate">
                    {title || 'Untitled Note'}
                  </h2>
                  <Pencil className="h-3.5 w-3.5 text-gray-400 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity shrink-0" />
                </div>
              ) : (
                <Input
                  id="note-title"
                  aria-label="Title"
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  autoFocus={!isEditing || isTitleEditing}
                  onBlur={() => {
                    if (title.trim()) setIsTitleEditing(false);
                  }}
                  placeholder="Note title..."
                  className="text-xl font-bold border-0 border-b rounded-none px-0 h-auto py-2 focus-visible:ring-0 focus-visible:border-gray-400 bg-transparent placeholder:text-gray-400 placeholder:font-normal"
                />
              )}
              {titleError && <p className="mt-1 text-xs text-red-600">{titleError}</p>}
            </div>

            {editorToolbar}

            {contentArea}

            <Separator />

            {metadataBlock}
          </fieldset>

          {/* ── Footer ─────────────────────────────────────────────────── */}
          <div
            className={`flex shrink-0 flex-col-reverse gap-3 border-t px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 ${colorCfg.border}`}
          >
            <div className="flex items-center gap-2 flex-wrap">
              {isEditing && onDelete && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200"
                  onClick={() => void handleDelete()}
                >
                  <Trash2 className="h-4 w-4 mr-1" /> Delete
                </Button>
              )}
              {isEditing && !isConverted && onConvertToTask && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          void afterSave(() => {
                            onConvertToTask(note!.id);
                            close();
                          });
                        }}
                      >
                        <ListTodo className="h-4 w-4 mr-1" /> Convert to Task
                        {localSummary && <Sparkles className="h-3 w-3 ml-1 text-purple-500" />}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-xs max-w-xs">
                      {localSummary
                        ? 'Task description will use the AI summary'
                        : 'Task description will use the raw note content. Generate a summary first for a cleaner task.'}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="mr-2 hidden text-[10px] text-gray-400 sm:inline">
                {navigator.platform.includes('Mac') ? 'Cmd' : 'Ctrl'}+S to save
              </span>
              <Button
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => tryAction(close)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className="bg-purple-600 hover:bg-purple-700 text-white"
              >
                {isSaving ? (
                  <div className="contents">
                    <Loader2 className="h-4 w-4 mr-1 animate-spin" /> Saving
                  </div>
                ) : (
                  <div className="contents">
                    <Save className="h-4 w-4 mr-1" /> {isEditing ? 'Save Changes' : 'Create Note'}
                  </div>
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <UnsavedChangesDialog {...dialogProps} isSaving={dialogProps.isSaving || isSaving} />
      {confirmDialog}
    </div>
  );
}
