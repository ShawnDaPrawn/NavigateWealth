/**
 * KBEntryPage — Create/Edit a knowledge base entry, as a page of its own
 * ("‹ Back to knowledge"; a long form is a page, never a dialog).
 *
 * Asks the questions an admin can actually answer, in the order they think
 * about them: what is it, what does it say, where does it belong, how much
 * should Vasco lean on it, and is it live. Tags and per-assistant scoping are
 * behind "More options" because most entries never need them.
 *
 * Two formats ask different questions:
 *   Adviser reference — upload the handbook (PDF/text); its text is read in
 *     the browser and goes to the adviser assistant only, by default.
 *   Linked web page — the address and how often to re-read it; the server
 *     fetches the page, so there is no content box.
 *
 * Guidelines: §7, §8.3
 */

import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ExternalLink,
  FileUp,
  Loader2,
} from 'lucide-react';
import { FormErrorBanner, PageHeader } from '../../../layout/page';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { Textarea } from '../../../../ui/textarea';
import { Button } from '../../../../ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../../../ui/collapsible';
import { cn } from '../../../../ui/utils';
import {
  KB_ENTRY_TYPE_CONFIG,
  KB_DEFAULT_CATEGORIES,
  KB_IMPORTANCE_OPTIONS,
  KB_REFRESH_INTERVAL_OPTIONS,
  KB_MAX_CONTENT_CHARS,
  KB_MAX_LONG_CONTENT_CHARS,
  ADVISER_ASSISTANT_ID,
  importanceFromPriority,
  priorityFromImportance,
  type KBImportance,
} from '../constants';
import { formatDateTime } from '../format';
import {
  DocumentReadError,
  REFERENCE_FILE_ACCEPT,
  extractDocumentText,
  splitIntoParts,
} from '../extractDocumentText';
import {
  VASCO_LIBRARIES,
  libraryOfScope,
  scopeOfLibrary,
  type VascoLibrary,
} from '../../../../../shared/vasco-libraries';
import type {
  KBEntry,
  KBEntryType,
  KBEntryStatus,
  CreateKBEntryInput,
  UpdateKBEntryInput,
} from '../types';

interface KBEntryPageProps {
  /** Back to the knowledge list without saving. */
  onClose: () => void;
  entry?: KBEntry | null; // null = create mode
  onSubmit: (data: CreateKBEntryInput | UpdateKBEntryInput) => void;
  isSubmitting: boolean;
  /** Replaces "Saving" while a long save runs (e.g. a handbook in parts). */
  submittingLabel?: string;
}

interface FormValues {
  title: string;
  type: KBEntryType;
  status: KBEntryStatus;
  content: string;
  question: string;
  answer: string;
  category: string;
  tags: string;
  agentScope: string; // 'all' or comma-separated IDs
  importance: KBImportance;
  sourceUrl: string;
  refreshIntervalDays: string;
  sourceFileName: string;
}

const EMPTY: FormValues = {
  title: '',
  type: 'article',
  status: 'active',
  content: '',
  question: '',
  answer: '',
  category: 'General',
  tags: '',
  agentScope: 'all',
  importance: 'normal',
  sourceUrl: '',
  refreshIntervalDays: '30',
  sourceFileName: '',
};

function toFormValues(entry: KBEntry): FormValues {
  return {
    title: entry.title,
    type: entry.type,
    status: entry.status,
    content: entry.type === 'qa' && entry.content === entry.answer ? '' : entry.content,
    question: entry.question || '',
    answer: entry.answer || '',
    category: entry.category,
    tags: entry.tags.join(', '),
    agentScope: entry.agentScope === 'all' ? 'all' : (entry.agentScope as string[]).join(', '),
    importance: importanceFromPriority(entry.priority),
    sourceUrl: entry.sourceUrl || '',
    refreshIntervalDays: String(entry.refreshIntervalDays ?? 30),
    sourceFileName: entry.sourceFileName || '',
  };
}

/** Formats whose text may be long (handbooks, fetched pages). */
function isLongFormat(type: KBEntryType): boolean {
  return type === 'reference' || type === 'link';
}

function looksLikeWebAddress(v: string): boolean {
  try {
    const u = new URL(v.trim());
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.');
  } catch {
    return false;
  }
}

const AVAILABILITY: Array<{ id: KBEntryStatus; label: string; description: string }> = [
  { id: 'active', label: 'Live', description: 'Vasco can use this entry as soon as you save.' },
  {
    id: 'draft',
    label: 'Draft',
    description: 'Kept here, but hidden from Vasco until you switch it on.',
  },
];

const FORM_ID = 'kb-entry-form';

export function KBEntryPage({
  onClose,
  entry,
  onSubmit,
  isSubmitting,
  submittingLabel,
}: KBEntryPageProps) {
  const isEditing = !!entry;
  const [moreOpen, setMoreOpen] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitted },
  } = useForm<FormValues>({ defaultValues: EMPTY });

  // Reset the form when the page opens for another entry (or a new one)
  useEffect(() => {
    if (entry) {
      reset(toFormValues(entry));
      setMoreOpen(entry.tags.length > 0);
    } else {
      reset(EMPTY);
      setMoreOpen(false);
    }
  }, [entry, reset]);

  const watchType = watch('type');
  const watchStatus = watch('status');
  const watchImportance = watch('importance');
  const watchScope = watch('agentScope');
  const isQA = watchType === 'qa';
  const isReference = watchType === 'reference';
  const isLink = watchType === 'link';
  const watchContent = watch('content');
  const watchFileName = watch('sourceFileName');
  const contentLimit = isLongFormat(watchType) ? KB_MAX_LONG_CONTENT_CHARS : KB_MAX_CONTENT_CHARS;
  // A new reference document longer than one entry is saved as several parts.
  const partCount =
    !isEditing && isReference && watchContent.length > contentLimit
      ? splitIntoParts(watchContent).length
      : 1;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState<{ page: number; pages: number } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);

  // The library is a reading of the entry's scope, so an entry saved before
  // libraries existed shows in the one its scope already puts it in.
  const scopeIds =
    watchScope === 'all'
      ? ('all' as const)
      : watchScope
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean);
  const selectedLibrary = libraryOfScope(scopeIds);
  const canonicalScope = scopeOfLibrary(selectedLibrary);
  const hasCustomScope =
    (scopeIds === 'all' ? 'all' : [...scopeIds].sort().join(',')) !==
    (canonicalScope === 'all' ? 'all' : [...canonicalScope].sort().join(','));
  const chooseLibrary = (library: VascoLibrary) => {
    const scope = scopeOfLibrary(library);
    setValue('agentScope', scope === 'all' ? 'all' : scope.join(', '));
  };

  // Adviser reference material is for the team unless the admin says
  // otherwise; a new entry switched to that format starts in Team only.
  const changeType = (type: KBEntryType) => {
    setValue('type', type);
    if (!isEditing && type === 'reference' && watchScope === 'all') {
      setValue('agentScope', ADVISER_ASSISTANT_ID);
    }
    if (!isEditing && type !== 'reference' && watchScope === ADVISER_ASSISTANT_ID) {
      setValue('agentScope', 'all');
    }
  };

  const readFile = async (file: File) => {
    setReadError(null);
    setReading({ page: 0, pages: 0 });
    try {
      const doc = await extractDocumentText(file, (page, pages) => setReading({ page, pages }));
      setValue('content', doc.text, { shouldValidate: isSubmitted });
      setValue('sourceFileName', file.name);
      if (!watch('title').trim()) {
        setValue(
          'title',
          file.name
            .replace(/\.[^.]+$/, '')
            .replace(/[_-]+/g, ' ')
            .trim(),
        );
      }
    } catch (err) {
      setReadError(err instanceof DocumentReadError ? err.message : 'That file could not be read.');
    } finally {
      setReading(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const onFormSubmit = (values: FormValues) => {
    const tags = values.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const agentScope =
      values.agentScope === 'all'
        ? ('all' as const)
        : values.agentScope
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

    const linked = values.type === 'link';
    const data: CreateKBEntryInput = {
      title: values.title.trim(),
      type: values.type,
      // The server requires `content` for non-Q&A types; for Q&A it is optional
      // extra context, and falls back to the answer so search has something.
      // A linked page's content is whatever the server fetches.
      content: linked ? '' : values.content || (isQA ? values.answer || '' : ''),
      question: isQA ? values.question : undefined,
      answer: isQA ? values.answer : undefined,
      category: values.category,
      tags,
      agentScope: agentScope === 'all' || agentScope.length === 0 ? 'all' : agentScope,
      priority: priorityFromImportance(values.importance),
      status: values.status,
      ...(linked
        ? {
            sourceUrl: values.sourceUrl.trim(),
            refreshIntervalDays: Number(values.refreshIntervalDays),
          }
        : {}),
      ...(values.type === 'reference' && values.sourceFileName
        ? { sourceFileName: values.sourceFileName }
        : {}),
    };
    if (linked && isEditing) delete (data as Partial<CreateKBEntryInput>).content;

    onSubmit(data);
  };

  const availabilityOptions =
    isEditing && entry?.status === 'archived'
      ? [
          ...AVAILABILITY,
          {
            id: 'archived' as KBEntryStatus,
            label: 'Archived',
            description: 'Kept for reference. Not used by Vasco.',
          },
        ]
      : AVAILABILITY;

  const submitLabel = isEditing
    ? 'Save changes'
    : isLink
      ? 'Fetch page and save'
      : partCount > 1
        ? `Save as ${partCount} parts`
        : watchStatus === 'active'
          ? 'Save and make live'
          : 'Save as draft';

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onClose}
        className="inline-flex items-center gap-1 text-sm text-nw-text-3 hover:text-nw-ink"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Back to knowledge
      </button>
      <PageHeader
        title={isEditing ? 'Edit entry' : 'New knowledge base entry'}
        description={
          isEditing
            ? 'Changes to a Live entry reach Vasco as soon as you save.'
            : 'Write it the way you would like Vasco to explain it. Plain language works best.'
        }
        actions={
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              form={FORM_ID}
              disabled={isSubmitting}
              className="gap-2 bg-purple-600 hover:bg-purple-700"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSubmitting
                ? (submittingLabel ?? (isLink ? 'Reading the page' : 'Saving'))
                : submitLabel}
            </Button>
          </>
        }
      />

      <form
        id={FORM_ID}
        onSubmit={handleSubmit(onFormSubmit)}
        className="max-w-[880px] space-y-5 rounded-xl border border-nw-line bg-white p-5 sm:p-6"
      >
        {isSubmitted && (
          <FormErrorBanner count={Object.keys(errors).length} action="save the entry" />
        )}
        {/* Title */}
        <div className="space-y-1.5">
          <Label htmlFor="kb-title">Title</Label>
          <Input
            id="kb-title"
            {...register('title', {
              // A linked page can take its title from the page itself.
              validate: (v) => isLink || v.trim().length > 0 || 'Add a title',
            })}
            placeholder={
              isLink
                ? 'e.g. SARS income tax tables (leave blank to use the page title)'
                : isReference
                  ? 'e.g. Financial Planning Handbook 2026'
                  : 'e.g. Tax-free savings account annual limit'
            }
            aria-invalid={errors.title ? true : undefined}
            className={errors.title ? 'border-red-400 focus-visible:ring-red-400' : undefined}
            autoFocus
          />
          <p className="text-xs text-gray-500">
            A short name. It identifies the entry in the list and tells Vasco what the text is
            about.
          </p>
          {errors.title && <p className="text-xs text-red-600">{errors.title.message}</p>}
        </div>

        {/* Format */}
        <div className="space-y-1.5">
          <Label>Format</Label>
          <Select value={watchType} onValueChange={(v) => changeType(v as KBEntryType)}>
            <SelectTrigger aria-label="Format">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(KB_ENTRY_TYPE_CONFIG) as KBEntryType[]).map((type) => (
                <SelectItem key={type} value={type}>
                  <span className="font-medium">{KB_ENTRY_TYPE_CONFIG[type].label}</span>
                  <span className="text-gray-500"> — {KB_ENTRY_TYPE_CONFIG[type].description}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Content */}
        {isQA ? (
          <div className="space-y-4 rounded-lg border border-gray-200 p-4 bg-gray-50/50">
            <div className="space-y-1.5">
              <Label htmlFor="kb-question">Question</Label>
              <Input
                id="kb-question"
                {...register('question', {
                  validate: (v) => !isQA || v.trim().length > 0 || 'Add the question people ask',
                })}
                placeholder="For example, when does the office open?"
                aria-invalid={errors.question ? true : undefined}
                className={
                  errors.question ? 'border-red-400 focus-visible:ring-red-400' : undefined
                }
              />
              {errors.question && <p className="text-xs text-red-600">{errors.question.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-answer">Answer</Label>
              <Textarea
                id="kb-answer"
                {...register('answer', {
                  validate: (v) =>
                    !isQA || v.trim().length > 0 || 'Add the answer Vasco should give',
                })}
                placeholder="For example, our office opens at 08:00 on weekdays."
                aria-invalid={errors.answer ? true : undefined}
                className={errors.answer ? 'border-red-400 focus-visible:ring-red-400' : undefined}
                rows={5}
              />
              {errors.answer && <p className="text-xs text-red-600">{errors.answer.message}</p>}
            </div>
          </div>
        ) : isLink ? (
          <div className="space-y-4 rounded-lg border border-gray-200 p-4 bg-gray-50/50">
            <div className="space-y-1.5">
              <Label htmlFor="kb-source-url">Web address</Label>
              <Input
                id="kb-source-url"
                // Not type="url": the browser's own check would pre-empt the
                // plain-words message below with its own tooltip.
                inputMode="url"
                autoComplete="url"
                {...register('sourceUrl', {
                  validate: (v) =>
                    !isLink ||
                    looksLikeWebAddress(v) ||
                    'Add the full web address, starting with https://',
                })}
                placeholder="https://www.sars.gov.za/tax-rates/income-tax/rates-of-tax-for-individuals/"
                aria-invalid={errors.sourceUrl ? true : undefined}
                className={
                  errors.sourceUrl ? 'border-red-400 focus-visible:ring-red-400' : undefined
                }
              />
              {errors.sourceUrl && (
                <p className="text-xs text-red-600">{errors.sourceUrl.message}</p>
              )}
              <p className="text-xs text-gray-500">
                The page is read when you save and its text is what the assistants use. Tables (like
                tax brackets) are kept row by row. Pages that only show their content with
                JavaScript cannot be read; link to a PDF or printable version instead.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>Check the page for changes</Label>
              <Select
                value={watch('refreshIntervalDays')}
                onValueChange={(v) => setValue('refreshIntervalDays', v)}
              >
                <SelectTrigger aria-label="How often to re-read the page">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KB_REFRESH_INTERVAL_OPTIONS.map((o) => (
                    <SelectItem key={o.days} value={String(o.days)}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-gray-500">
                If a check fails, the last good copy keeps being used and the entry shows why.
              </p>
            </div>
            {isEditing && entry?.lastFetchedAt && (
              <div className="space-y-2 border-t border-gray-200 pt-3">
                <p
                  className={cn(
                    'text-xs inline-flex items-center gap-1.5',
                    entry.fetchStatus === 'error' ? 'text-amber-700' : 'text-green-700',
                  )}
                >
                  {entry.fetchStatus === 'error' ? (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  {entry.fetchStatus === 'error'
                    ? `Last check failed ${formatDateTime(entry.lastFetchedAt)}: ${entry.fetchError ?? 'unknown error'}`
                    : `Last read ${formatDateTime(entry.lastFetchedAt)}`}
                </p>
                {entry.content && (
                  <details className="text-xs text-gray-600">
                    <summary className="cursor-pointer text-gray-700">
                      Text the assistants use ({entry.content.length.toLocaleString('en-ZA')}{' '}
                      characters)
                    </summary>
                    <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded border border-gray-200 bg-white p-2 font-sans">
                      {entry.content.slice(0, 5000)}
                      {entry.content.length > 5000 ? '\n…' : ''}
                    </pre>
                  </details>
                )}
                {entry.sourceUrl && (
                  <a
                    href={entry.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-purple-700 hover:underline"
                  >
                    Open the page <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="kb-content">{isReference ? 'Document text' : 'Content'}</Label>
            {isReference && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-gray-300 bg-gray-50/50 p-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={REFERENCE_FILE_ACCEPT}
                  className="hidden"
                  aria-label="Upload a document"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void readFile(file);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  disabled={!!reading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {reading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileUp className="h-3.5 w-3.5" />
                  )}
                  {watchContent ? 'Replace with a file' : 'Upload a document'}
                </Button>
                <span className="text-xs text-gray-500">
                  {reading
                    ? reading.pages > 0
                      ? `Reading page ${reading.page} of ${reading.pages}…`
                      : 'Opening the file…'
                    : watchFileName
                      ? `From ${watchFileName}`
                      : 'PDF, text, Markdown or a saved web page. The text is read on this computer; only the text is saved.'}
                </span>
                {readError && <p className="w-full text-xs text-red-600">{readError}</p>}
              </div>
            )}
            <Textarea
              id="kb-content"
              {...register('content', {
                validate: (v) => {
                  if (isQA || isLink) return true;
                  if (v.trim().length === 0)
                    return isReference
                      ? 'Upload the document or paste its text'
                      : 'Add the content Vasco should know';
                  // A new reference document is split into parts; anything else must fit.
                  if (v.length > contentLimit && !(isReference && !isEditing)) {
                    return `Too long: ${v.length.toLocaleString('en-ZA')} characters. One entry holds at most ${contentLimit.toLocaleString('en-ZA')} — split it into several entries.`;
                  }
                  return true;
                },
              })}
              placeholder={
                isReference
                  ? 'Upload a document above, or paste its text here.'
                  : 'Write the facts, rules or explanation here. Long entries are split into passages automatically.'
              }
              rows={isReference ? 12 : 8}
            />
            {errors.content && <p className="text-xs text-red-600">{errors.content.message}</p>}
            {isReference && watchContent.length > 0 && (
              <p className="text-xs text-gray-500">
                {watchContent.length.toLocaleString('en-ZA')} characters.
                {partCount > 1
                  ? ` That is more than one entry holds, so it will be saved as ${partCount} parts ("${watch('title').trim() || 'Title'} (part 1 of ${partCount})" and so on).`
                  : ''}
              </p>
            )}
            {isReference && (
              <p className="text-xs text-gray-500">
                Reference material goes to the adviser assistant (AI Intelligence) only, not to
                clients or the public site. Change that under More options.
              </p>
            )}
          </div>
        )}

        {/* Category */}
        <div className="space-y-1.5">
          <Label>Category</Label>
          <Select value={watch('category')} onValueChange={(v) => setValue('category', v)}>
            <SelectTrigger aria-label="Category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KB_DEFAULT_CATEGORIES.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Importance */}
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium leading-none">Importance</legend>
          <div
            className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1"
            role="radiogroup"
            aria-label="Importance"
          >
            {KB_IMPORTANCE_OPTIONS.map((opt) => {
              const selected = watchImportance === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setValue('importance', opt.id)}
                  className={cn(
                    'rounded-lg border px-3 py-2 text-left transition-colors',
                    selected
                      ? 'border-purple-400 bg-purple-50 text-purple-900'
                      : 'border-gray-200 hover:border-gray-300 text-gray-700',
                  )}
                >
                  <span className="block text-sm font-medium">{opt.label}</span>
                  <span className="block text-[11px] text-gray-500">{opt.description}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-gray-500">
            When several entries match a question, higher importance wins. It does not make an
            unrelated entry appear.
          </p>
        </fieldset>

        {/* Availability */}
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium leading-none">Availability</legend>
          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1"
            role="radiogroup"
            aria-label="Availability"
          >
            {availabilityOptions.map((opt) => {
              const selected = watchStatus === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setValue('status', opt.id)}
                  className={cn(
                    'rounded-lg border px-3 py-2.5 text-left transition-colors flex items-start gap-3',
                    selected
                      ? opt.id === 'active'
                        ? 'border-green-400 bg-green-50'
                        : 'border-gray-400 bg-gray-50'
                      : 'border-gray-200 hover:border-gray-300',
                  )}
                >
                  <span
                    className={cn(
                      'mt-1 h-2.5 w-2.5 rounded-full shrink-0',
                      opt.id === 'active' ? 'bg-green-500' : 'bg-gray-400',
                    )}
                  />
                  <span>
                    <span className="block text-sm font-medium text-gray-900">{opt.label}</span>
                    <span className="block text-[11px] text-gray-500">{opt.description}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Library: who may be told this */}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-gray-900">Who may be told this</legend>
          <div role="radiogroup" aria-label="Library" className="grid gap-2 sm:grid-cols-3">
            {VASCO_LIBRARIES.map((library) => {
              const selected = library.id === selectedLibrary;
              return (
                <button
                  key={library.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => chooseLibrary(library.id)}
                  className={cn(
                    'rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400',
                    selected
                      ? 'border-purple-300 bg-purple-50'
                      : 'border-gray-200 bg-white hover:bg-gray-50',
                  )}
                >
                  <span className="block text-sm font-medium text-gray-900">{library.name}</span>
                  <span className="block text-[11px] font-medium text-purple-700">
                    {library.audience}
                  </span>
                  <span className="mt-1 block text-[11px] text-gray-500">
                    {library.description}
                  </span>
                </button>
              );
            })}
          </div>
          {hasCustomScope && (
            <p className="text-xs text-amber-700">
              This entry was limited to a custom set of assistants. It keeps that until you choose a
              library here.
            </p>
          )}
        </fieldset>

        {/* More options */}
        <Collapsible open={moreOpen} onOpenChange={setMoreOpen}>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-700 hover:text-gray-900"
            >
              <ChevronDown
                className={cn('h-4 w-4 transition-transform', moreOpen && 'rotate-180')}
              />
              More options
              <span className="text-xs text-gray-400 font-normal">tags</span>
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-4 pt-3">
            <div className="space-y-1.5">
              <Label htmlFor="kb-tags">Tags</Label>
              <Input id="kb-tags" {...register('tags')} placeholder="tax, savings, limits" />
              <p className="text-xs text-gray-500">
                Comma-separated. Only used for searching this list.
              </p>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </form>
    </div>
  );
}
