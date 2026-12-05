/**
 * KnowledgeBase — the Knowledge tab.
 *
 * Top: is what I see actually reaching Vasco? (KnowledgeSourcesPanel)
 * Then the three libraries, which decide who may be told a thing: General
 * (everyone), Advanced (clients and the team), Team only. Choosing one filters
 * the entries below and is where an upload goes by default.
 * Below: the entries themselves, with two ways in (Upload Markdown, New
 * entry), one primary per-row control (the Live switch) and everything else
 * behind a menu.
 *
 * Guidelines: §7, §8.3
 */

import React, { useState, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import {
  Search,
  Plus,
  Loader2,
  FileText,
  HelpCircle,
  Code,
  Shield,
  MessageCircleQuestion,
  MoreHorizontal,
  Pencil,
  Trash2,
  Archive,
  ArchiveRestore,
  Eye,
  Inbox,
  Tag,
  Star,
  Upload,
  Users,
  BookOpen,
  Globe,
  RefreshCw,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import { Input } from '../../../../ui/input';
import { Badge } from '../../../../ui/badge';
import { Button } from '../../../../ui/button';
import { Switch } from '../../../../ui/switch';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../ui/alert-dialog';
import { Tabs } from '../../../../ui/tabs';
import { cn } from '../../../../ui/utils';
import { SegmentedList, SegmentedTrigger, useRecordInUrl, useUrlState } from '../../../layout/page';
import {
  useKBEntries,
  useCreateKBEntry,
  useUpdateKBEntry,
  useDeleteKBEntry,
  useRagIndexStatus,
  useTriggerReindex,
  useRefreshKBLink,
  useCreateKBEntryInParts,
  useUploadToLibrary,
} from '../hooks';
import {
  VASCO_LIBRARIES,
  libraryOfScope,
  type VascoLibrary,
} from '../../../../../shared/vasco-libraries';

import {
  KB_ENTRY_TYPE_CONFIG,
  KB_STATUS_CONFIG,
  KB_DEFAULT_CATEGORIES,
  KB_IMPORTANCE_OPTIONS,
  KB_MAX_LONG_CONTENT_CHARS,
  importanceFromPriority,
  KB_ENTRY_PARAM,
} from '../constants';
import { formatDate, formatDateTime } from '../format';
import { KBEntryPage } from './KBEntryPage';
import { KnowledgeSourcesPanel } from './KnowledgeSourcesPanel';
import { LibraryUploadDialog } from './LibraryUploadDialog';
import type {
  KBEntry,
  KBEntryType,
  KBEntryStatus,
  CreateKBEntryInput,
  UpdateKBEntryInput,
} from '../types';

// ── Icon resolver for entry type ───────────────────────────────────────────
const TYPE_ICON_MAP: Record<string, React.ElementType> = {
  HelpCircle,
  FileText,
  Code,
  Shield,
  MessageCircleQuestion,
  BookOpen,
  Globe,
};
function resolveTypeIcon(slug: string): React.ElementType {
  return TYPE_ICON_MAP[slug] || FileText;
}

type StatusFilter = KBEntryStatus | 'all';
const STATUS_FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Live' },
  { id: 'draft', label: 'Draft' },
  { id: 'archived', label: 'Archived' },
];
const STATUS_FILTER_IDS = STATUS_FILTERS.map((f) => f.id);
const TYPE_FILTER_IDS = ['all', ...Object.keys(KB_ENTRY_TYPE_CONFIG)] as Array<KBEntryType | 'all'>;

type LibraryFilter = VascoLibrary | 'all';
const LIBRARY_FILTER_IDS: LibraryFilter[] = ['all', ...VASCO_LIBRARIES.map((l) => l.id)];
const LIBRARY_NAME = Object.fromEntries(VASCO_LIBRARIES.map((l) => [l.id, l.name])) as Record<
  VascoLibrary,
  string
>;

/** The entry form open on the page: a new entry, or the entry being edited. */
type OpenForm = { mode: 'new' } | { mode: 'edit'; entry: KBEntry };

export function KnowledgeBase() {
  const { data: entries, isLoading } = useKBEntries();
  const { data: indexStatus, isLoading: indexLoading } = useRagIndexStatus();
  const rebuild = useTriggerReindex();
  const createEntry = useCreateKBEntry();
  const updateEntry = useUpdateKBEntry();
  const deleteEntry = useDeleteKBEntry();
  const refreshLink = useRefreshKBLink();
  const createInParts = useCreateKBEntryInParts();
  const savingParts = createInParts.progress;
  const upload = useUploadToLibrary();
  const [uploadOpen, setUploadOpen] = useState(false);

  // The entry form is a page with its own address (?entry=new or ?entry=<id>)
  const [openForm, setOpenForm] = useState<OpenForm | null>(null);
  const editingEntry = openForm?.mode === 'edit' ? openForm.entry : null;
  const [deleteConfirm, setDeleteConfirm] = useState<KBEntry | null>(null);
  const [previewEntry, setPreviewEntry] = useState<KBEntry | null>(null);

  // Filters — status, format and category are in the address; search is not
  const [, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useUrlState<StatusFilter>(
    'status',
    'all',
    STATUS_FILTER_IDS,
  );
  const [typeFilter, setTypeFilter] = useUrlState<KBEntryType | 'all'>(
    'format',
    'all',
    TYPE_FILTER_IDS,
  );
  const [libraryFilter, setLibraryFilter] = useUrlState<LibraryFilter>(
    'library',
    'all',
    LIBRARY_FILTER_IDS,
  );

  const categories = useMemo(() => {
    const set = new Set<string>(KB_DEFAULT_CATEGORIES as unknown as string[]);
    entries?.forEach((e) => e.category && set.add(e.category));
    return Array.from(set).sort();
  }, [entries]);
  const categoryFilterIds = useMemo(() => ['all', ...categories], [categories]);
  const [categoryFilter, setCategoryFilter] = useUrlState<string>(
    'category',
    'all',
    categoryFilterIds,
  );

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = { all: 0, active: 0, draft: 0, archived: 0 };
    for (const e of entries ?? []) {
      c.all++;
      c[e.status]++;
    }
    return c;
  }, [entries]);

  // How much each library holds, and how much of that is live.
  const libraryCounts = useMemo(() => {
    const c: Record<VascoLibrary, { total: number; live: number }> = {
      general: { total: 0, live: 0 },
      advanced: { total: 0, live: 0 },
      team: { total: 0, live: 0 },
    };
    for (const e of entries ?? []) {
      const library = c[libraryOfScope(e.agentScope)];
      library.total++;
      if (e.status === 'active') library.live++;
    }
    return c;
  }, [entries]);

  const filtered = useMemo(() => {
    if (!entries) return [];
    const lower = search.trim().toLowerCase();
    return entries
      .filter((entry) => {
        if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
        if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
        if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
        if (libraryFilter !== 'all' && libraryOfScope(entry.agentScope) !== libraryFilter) {
          return false;
        }
        if (lower) {
          return (
            entry.title.toLowerCase().includes(lower) ||
            entry.content.toLowerCase().includes(lower) ||
            entry.category.toLowerCase().includes(lower) ||
            entry.tags.some((t) => t.toLowerCase().includes(lower)) ||
            (entry.question?.toLowerCase().includes(lower) ?? false) ||
            (entry.answer?.toLowerCase().includes(lower) ?? false)
          );
        }
        return true;
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [entries, search, statusFilter, typeFilter, categoryFilter, libraryFilter]);

  const isFiltered =
    search.trim() !== '' ||
    statusFilter !== 'all' ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    libraryFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    // One address change: separate setters in one tick would overwrite each other.
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        params.delete('status');
        params.delete('format');
        params.delete('category');
        params.delete('library');
        return params;
      },
      { replace: true },
    );
  };

  const handleCreate = useCallback(() => setOpenForm({ mode: 'new' }), []);

  const handleEdit = useCallback((entry: KBEntry) => setOpenForm({ mode: 'edit', entry }), []);

  const closeForm = useCallback(() => setOpenForm(null), []);

  useRecordInUrl(
    KB_ENTRY_PARAM,
    openForm ? (openForm.mode === 'new' ? 'new' : openForm.entry.id) : null,
    {
      ready: !isLoading,
      openFromUrl: (id) => {
        if (id === 'new') {
          setOpenForm({ mode: 'new' });
          return 'opened';
        }
        if (!entries) return 'waiting';
        const entry = entries.find((e) => e.id === id);
        if (!entry) {
          toast.error('Entry not found');
          return 'missing';
        }
        setOpenForm({ mode: 'edit', entry });
        return 'opened';
      },
      closeFromUrl: () => setOpenForm(null),
    },
  );

  const handleFormSubmit = useCallback(
    (data: CreateKBEntryInput | UpdateKBEntryInput) => {
      if (editingEntry) {
        updateEntry.mutate(
          { id: editingEntry.id, input: data as UpdateKBEntryInput },
          { onSuccess: closeForm },
        );
      } else if (
        data.type === 'reference' &&
        (data.content?.length ?? 0) > KB_MAX_LONG_CONTENT_CHARS
      ) {
        createInParts.mutate(data as CreateKBEntryInput, { onSuccess: closeForm });
      } else {
        createEntry.mutate(data as CreateKBEntryInput, { onSuccess: closeForm });
      }
    },
    [editingEntry, updateEntry, createEntry, closeForm, createInParts],
  );

  const handleStatusChange = useCallback(
    (entry: KBEntry, newStatus: KBEntryStatus) => {
      updateEntry.mutate({ id: entry.id, input: { status: newStatus } });
    },
    [updateEntry],
  );

  const confirmDelete = useCallback(() => {
    if (deleteConfirm) {
      deleteEntry.mutate(deleteConfirm.id, { onSuccess: () => setDeleteConfirm(null) });
    }
  }, [deleteConfirm, deleteEntry]);

  // An open entry form is the page.
  if (openForm) {
    return (
      <KBEntryPage
        entry={editingEntry}
        onClose={closeForm}
        onSubmit={handleFormSubmit}
        isSubmitting={createEntry.isPending || updateEntry.isPending || createInParts.isPending}
        submittingLabel={
          savingParts
            ? `Saving part ${Math.min(savingParts.done + 1, savingParts.total)} of ${savingParts.total}…`
            : undefined
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <KnowledgeSourcesPanel
        status={indexStatus}
        isLoading={indexLoading}
        onRebuild={() => rebuild.mutate()}
        isRebuilding={rebuild.isPending}
        progress={rebuild.progress}
      />

      {/* Libraries: who may be told what */}
      <section className="space-y-3" aria-labelledby="kb-libraries-heading">
        <div>
          <h2 id="kb-libraries-heading" className="text-base font-semibold text-gray-900">
            Your libraries
          </h2>
          <p className="text-xs text-gray-500">
            Everything you add goes into one of three libraries, and the library decides who Vasco
            may tell. Client figures are not kept here: Vasco reads those from the platform itself.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {VASCO_LIBRARIES.map((library) => {
            const selected = libraryFilter === library.id;
            const count = libraryCounts[library.id];
            return (
              <button
                key={library.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setLibraryFilter(selected ? 'all' : library.id)}
                className={cn(
                  'rounded-xl border bg-white p-4 text-left shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400',
                  selected ? 'border-purple-400 ring-1 ring-purple-300' : 'border-gray-100',
                  !selected && 'hover:border-purple-200',
                )}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-gray-900">{library.name}</span>
                  <span className="text-xs tabular-nums text-gray-500">
                    {count.live} live
                    {count.total > count.live ? ` · ${count.total - count.live} not live` : ''}
                  </span>
                </span>
                <span className="mt-1 flex items-center gap-1 text-xs font-medium text-purple-700">
                  <Users className="h-3 w-3" aria-hidden="true" />
                  {library.audience}
                </span>
                <span className="mt-1.5 block text-xs text-gray-500">{library.description}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Toolbar */}
      <section className="space-y-3" aria-label="Knowledge base entries">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div>
            <h2 className="text-base font-semibold text-gray-900">
              {libraryFilter === 'all'
                ? 'Everything you have added'
                : `${LIBRARY_NAME[libraryFilter]} library`}
            </h2>
            <p className="text-xs text-gray-500">
              Upload your own Markdown, or write an entry here: house views, planning guides, fees,
              product rules. Pages on other sites (like the SARS tax tables) go in as Linked web
              page and are kept up to date for you. Switch an entry to Live and it is used straight
              away.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 lg:ml-auto">
            <Button variant="outline" onClick={() => setUploadOpen(true)} className="gap-2">
              <Upload className="h-4 w-4" />
              Upload Markdown
            </Button>
            <Button onClick={handleCreate} className="gap-2 bg-purple-600 hover:bg-purple-700">
              <Plus className="h-4 w-4" />
              New entry
            </Button>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-3 flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input
              placeholder="Search entries…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
              aria-label="Search entries"
            />
          </div>

          <Tabs
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as StatusFilter)}
          >
            <SegmentedList aria-label="Filter by status">
              {STATUS_FILTERS.map((f) => (
                <SegmentedTrigger key={f.id} value={f.id}>
                  {f.label}
                  <span className="ml-1 text-gray-400 tabular-nums">{counts[f.id]}</span>
                </SegmentedTrigger>
              ))}
            </SegmentedList>
          </Tabs>

          <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as KBEntryType | 'all')}>
            <SelectTrigger className="w-full lg:w-[150px]" aria-label="Filter by format">
              <SelectValue placeholder="Format" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All formats</SelectItem>
              {(Object.keys(KB_ENTRY_TYPE_CONFIG) as KBEntryType[]).map((type) => (
                <SelectItem key={type} value={type}>
                  {KB_ENTRY_TYPE_CONFIG[type].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-full lg:w-[180px]" aria-label="Filter by category">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {categories.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Results Count */}
        <div className="flex items-center gap-3 text-sm text-gray-500">
          <span>
            {filtered.length} {filtered.length === 1 ? 'entry' : 'entries'}
            {isFiltered ? ' match' : ''}
          </span>
          {isFiltered && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs text-purple-700 hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Entry List */}
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-purple-600" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-12 text-center">
            <Inbox className="h-8 w-8 text-gray-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-gray-700 mb-1">
              {entries?.length === 0 ? 'No entries yet' : 'No entries match these filters'}
            </p>
            <p className="text-xs text-gray-500 mb-4 max-w-md mx-auto">
              {entries?.length === 0
                ? 'Upload your own Markdown or add an entry. Anything you mark Live is used in answers immediately; published articles are already covered.'
                : 'Try a different search or clear the filters.'}
            </p>
            {entries?.length === 0 ? (
              <Button onClick={handleCreate} className="gap-2 bg-purple-600 hover:bg-purple-700">
                <Plus className="h-4 w-4" />
                Add your first entry
              </Button>
            ) : (
              <Button variant="outline" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((entry) => (
              <EntryCard
                key={entry.id}
                entry={entry}
                onEdit={handleEdit}
                onDelete={setDeleteConfirm}
                onStatusChange={handleStatusChange}
                onPreview={setPreviewEntry}
                onRefresh={(e) => refreshLink.mutate(e.id)}
                isRefreshing={refreshLink.isPending && refreshLink.variables === entry.id}
                isUpdating={updateEntry.isPending}
              />
            ))}
          </div>
        )}
      </section>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteConfirm} onOpenChange={(open) => !open && setDeleteConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{deleteConfirm?.title}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the entry permanently and Vasco stops using it immediately. If you might
              want it back later, archive it instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-red-600 hover:bg-red-700">
              {deleteEntry.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Preview Modal */}
      {previewEntry && <PreviewModal entry={previewEntry} onClose={() => setPreviewEntry(null)} />}

      {uploadOpen && (
        <LibraryUploadDialog
          open
          initialLibrary={libraryFilter === 'all' ? 'general' : libraryFilter}
          onClose={() => setUploadOpen(false)}
          onUpload={(input) => upload.mutate(input, { onSuccess: () => setUploadOpen(false) })}
          isUploading={upload.isPending}
          progress={upload.progress}
        />
      )}
    </div>
  );
}

// ── Entry Card ─────────────────────────────────────────────────────────────
function EntryCard({
  entry,
  onEdit,
  onDelete,
  onStatusChange,
  onPreview,
  onRefresh,
  isRefreshing,
  isUpdating,
}: {
  entry: KBEntry;
  onEdit: (entry: KBEntry) => void;
  onDelete: (entry: KBEntry) => void;
  onStatusChange: (entry: KBEntry, status: KBEntryStatus) => void;
  onPreview: (entry: KBEntry) => void;
  onRefresh: (entry: KBEntry) => void;
  isRefreshing: boolean;
  isUpdating: boolean;
}) {
  const typeCfg = KB_ENTRY_TYPE_CONFIG[entry.type];
  const statusCfg = KB_STATUS_CONFIG[entry.status];
  const TypeIcon = resolveTypeIcon(typeCfg.icon);
  const importance = importanceFromPriority(entry.priority);
  const importanceCfg = KB_IMPORTANCE_OPTIONS.find((o) => o.id === importance);
  const isLive = entry.status === 'active';
  const library = libraryOfScope(entry.agentScope);
  const isLink = entry.type === 'link';
  const linkHost = isLink && entry.sourceUrl ? safeHostname(entry.sourceUrl) : null;

  return (
    <div
      className={cn(
        'bg-white rounded-xl border shadow-sm p-4 sm:p-5 hover:shadow-md transition-shadow',
        isLive ? 'border-gray-100' : 'border-gray-100 opacity-80',
      )}
    >
      <div className="flex items-start gap-4">
        <div className="p-2.5 rounded-lg shrink-0 bg-gray-100">
          <TypeIcon className="h-5 w-5 text-gray-600" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <h3 className="text-sm font-semibold text-gray-900 truncate">{entry.title}</h3>
            <Badge className={cn('text-[10px] shrink-0', statusCfg.badgeClass)}>
              <span
                className={cn('w-1.5 h-1.5 rounded-full mr-1 inline-block', statusCfg.dotClass)}
              />
              {statusCfg.label}
            </Badge>
            <Badge variant="outline" className="text-[10px] shrink-0 text-gray-600">
              {typeCfg.label}
            </Badge>
            <Badge
              variant="outline"
              className={cn(
                'text-[10px] shrink-0',
                library === 'general'
                  ? 'border-green-200 text-green-700'
                  : library === 'advanced'
                    ? 'border-blue-200 text-blue-700'
                    : 'border-amber-200 text-amber-800',
              )}
            >
              {LIBRARY_NAME[library]}
            </Badge>
          </div>

          {isLink && entry.sourceUrl ? (
            <div className="mb-2 space-y-1">
              <a
                href={entry.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-purple-700 hover:underline break-all"
              >
                {linkHost ?? entry.sourceUrl}
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
              {entry.fetchStatus === 'error' ? (
                <p className="text-xs text-amber-700 inline-flex items-start gap-1">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
                  Last check failed
                  {entry.lastFetchedAt ? ` ${formatDateTime(entry.lastFetchedAt)}` : ''}:{' '}
                  {(entry.fetchError ?? 'unknown error').replace(/\.$/, '')}. The previous copy is
                  still in use.
                </p>
              ) : entry.lastFetchedAt ? (
                <p className="text-xs text-gray-500">
                  Read {formatDateTime(entry.lastFetchedAt)}
                  {entry.refreshIntervalDays
                    ? ` · checked again every ${entry.refreshIntervalDays === 1 ? 'day' : `${entry.refreshIntervalDays} days`}`
                    : ' · checked only when you refresh'}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-gray-500 line-clamp-2 mb-2">
              {entry.type === 'qa' ? entry.question || entry.content : entry.content}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400">
            <span className="inline-flex items-center gap-1">
              <Tag className="h-3 w-3" />
              {entry.category}
            </span>
            <span>Updated {formatDate(entry.updatedAt)}</span>
            {importance !== 'normal' && importanceCfg && (
              <span className="inline-flex items-center gap-1 text-amber-700">
                <Star className="h-3 w-3" />
                {importanceCfg.label} importance
              </span>
            )}
            {entry.tags.length > 0 && (
              <span className="inline-flex items-center gap-1">
                {entry.tags.slice(0, 3).map((tag) => (
                  <span
                    key={tag}
                    className="bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded text-[10px]"
                  >
                    {tag}
                  </span>
                ))}
                {entry.tags.length > 3 && <span>+{entry.tags.length - 3}</span>}
              </span>
            )}
          </div>
        </div>

        {/* Primary control: Live switch */}
        {entry.status !== 'archived' && (
          <label className="flex items-center gap-2 shrink-0 cursor-pointer select-none">
            <span className="text-xs font-medium text-gray-600 hidden sm:inline">Live</span>
            <Switch
              checked={isLive}
              disabled={isUpdating}
              onCheckedChange={(checked) => onStatusChange(entry, checked ? 'active' : 'draft')}
              aria-label={`${entry.title}: available to Vasco`}
            />
          </label>
        )}

        {/* Everything else */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 shrink-0"
              aria-label={`More actions for ${entry.title}`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => onEdit(entry)} className="gap-2">
              <Pencil className="h-3.5 w-3.5" /> Edit
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onPreview(entry)} className="gap-2">
              <Eye className="h-3.5 w-3.5" /> Preview
            </DropdownMenuItem>
            {isLink && (
              <DropdownMenuItem
                onClick={() => onRefresh(entry)}
                disabled={isRefreshing}
                className="gap-2"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')} /> Refresh
                now
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            {entry.status === 'archived' ? (
              <DropdownMenuItem
                onClick={() => onStatusChange(entry, 'active')}
                className="gap-2 text-green-700"
              >
                <ArchiveRestore className="h-3.5 w-3.5" /> Restore and make live
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                onClick={() => onStatusChange(entry, 'archived')}
                className="gap-2 text-amber-700"
              >
                <Archive className="h-3.5 w-3.5" /> Archive
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => onDelete(entry)}
              className="gap-2 text-red-600 focus:text-red-600 focus:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function safeHostname(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

// ── Preview Modal ──────────────────────────────────────────────────────────
function PreviewModal({ entry, onClose }: { entry: KBEntry; onClose: () => void }) {
  const typeCfg = KB_ENTRY_TYPE_CONFIG[entry.type];
  const statusCfg = KB_STATUS_CONFIG[entry.status];
  const importanceCfg = KB_IMPORTANCE_OPTIONS.find(
    (o) => o.id === importanceFromPriority(entry.priority),
  );

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex flex-wrap items-center gap-2">
            {entry.title}
            <Badge variant="outline" className="text-[10px]">
              {typeCfg.label}
            </Badge>
            <Badge className={cn('text-[10px]', statusCfg.badgeClass)}>{statusCfg.label}</Badge>
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="text-left space-y-4 mt-3">
              <p className="text-xs text-gray-500">
                This is the text Vasco can quote from when the entry is Live.
              </p>
              {entry.type === 'qa' && entry.question && (
                <div className="bg-blue-50 rounded-lg p-3 border border-blue-100">
                  <p className="text-xs font-semibold text-blue-600 mb-1">Question</p>
                  <p className="text-sm text-gray-800">{entry.question}</p>
                </div>
              )}
              {entry.type === 'qa' && entry.answer && (
                <div className="bg-green-50 rounded-lg p-3 border border-green-100">
                  <p className="text-xs font-semibold text-green-600 mb-1">Answer</p>
                  <p className="text-sm text-gray-800 whitespace-pre-wrap">{entry.answer}</p>
                </div>
              )}
              {entry.content && (
                <div>
                  <p className="text-xs font-semibold text-gray-500 mb-1">
                    {entry.type === 'qa' ? 'Extra context' : 'Content'}
                  </p>
                  <div className="bg-gray-50 rounded-lg p-3 border border-gray-100 max-h-[40vh] overflow-y-auto">
                    <p className="text-sm text-gray-800 whitespace-pre-wrap">
                      {entry.content.length > 20000
                        ? `${entry.content.slice(0, 20000)}\n\n… ${(entry.content.length - 20000).toLocaleString('en-ZA')} more characters`
                        : entry.content}
                    </p>
                  </div>
                </div>
              )}
              <dl className="grid grid-cols-2 gap-3 text-xs text-gray-500 pt-2 border-t">
                <div>
                  <dt className="font-medium inline">Category:</dt>{' '}
                  <dd className="inline">{entry.category}</dd>
                </div>
                <div>
                  <dt className="font-medium inline">Importance:</dt>{' '}
                  <dd className="inline">{importanceCfg?.label ?? 'Normal'}</dd>
                </div>
                <div>
                  <dt className="font-medium inline">Tags:</dt>{' '}
                  <dd className="inline">{entry.tags.join(', ') || 'None'}</dd>
                </div>
                <div>
                  <dt className="font-medium inline">Library:</dt>{' '}
                  <dd className="inline">{LIBRARY_NAME[libraryOfScope(entry.agentScope)]}</dd>
                </div>
                <div>
                  <dt className="font-medium inline">Created:</dt>{' '}
                  <dd className="inline">{formatDate(entry.createdAt)}</dd>
                </div>
                <div>
                  <dt className="font-medium inline">Updated:</dt>{' '}
                  <dd className="inline">{formatDate(entry.updatedAt)}</dd>
                </div>
              </dl>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>Close</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
