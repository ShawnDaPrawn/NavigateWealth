/**
 * The forms page: every form the practice uses, in one list, the ones built
 * here and the PDFs uploaded as a provider made them. Open a form to see it,
 * fill it with a client's details and download it; tick several, built or
 * uploaded, to do the same with all of them at once, as one PDF, or to keep
 * them as a pack that opens them together again in one step.
 *
 * Building a form is a page of its own (?build=form), and so is a form
 * (?form=<id>, or several ids joined by commas): this page only lists them.
 * The firm's letterhead has a page too (?letterhead=…): letters are composed
 * from there.
 */
import React, { Suspense, useMemo, useState } from 'react';
import { FileText, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Skeleton } from '../../../../../ui/skeleton';
import { DsButton, DsState, ErrorState } from '../../../../layout/page';
import type { FormPack } from '../../api';
import type { FormDefinition } from '../../types';
import { FormsTable, type FormRowActions } from './FormsTable';
import { inPrintOrder, isArchived } from './formLibrary';

const SavePackDialog = React.lazy(() =>
  import('./SavePackDialog').then((m) => ({ default: m.SavePackDialog })),
);

interface FormsLibraryProps extends FormRowActions {
  /** The forms to list: the workspace leaves out the legal documents' sources. */
  forms: FormDefinition[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  /** Why the uploaded PDFs could not load; the built forms still list. */
  uploadsError?: string | null;
  onRetryUploads?: () => void;
  onBuildForm: () => void;
  /** The letterhead's page, where a letter is composed. */
  onOpenLetterhead: () => void;
  onUploadForm: () => void;
  /** Opens these forms together, ready to fill with a client's details when `fill`. */
  onOpenSeveral: (ids: string[], fill: boolean) => void;
  /** The packs, shown above the forms. */
  packs?: React.ReactNode;
  /** Keeps the ticked forms as a pack; left out for those who may not. */
  savePack?: (name: string, formIds: string[]) => Promise<FormPack>;
}

type Shelf = 'current' | 'archived';

const byName = (a: FormDefinition, b: FormDefinition) =>
  a.name.localeCompare(b.name, 'en-ZA', { sensitivity: 'base' });

export function FormsLibrary({
  forms,
  loading,
  error,
  onRetry,
  uploadsError,
  onRetryUploads,
  onBuildForm,
  onOpenLetterhead,
  onUploadForm,
  onOpenSeveral,
  packs,
  savePack,
  ...rowActions
}: FormsLibraryProps) {
  const [search, setSearch] = useState('');
  const [shelf, setShelf] = useState<Shelf>('current');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [packing, setPacking] = useState(false);

  const archivedCount = forms.filter(isArchived).length;
  const onShelf = shelf === 'archived' && archivedCount > 0 ? 'archived' : 'current';
  const shelved = useMemo(
    () => forms.filter((form) => isArchived(form) === (onShelf === 'archived')).sort(byName),
    [forms, onShelf],
  );
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return shelved;
    return shelved.filter(
      (form) =>
        form.name.toLowerCase().includes(term) || form.description.toLowerCase().includes(term),
    );
  }, [shelved, search]);

  // Only forms still on the list count: one deleted or archived drops out.
  // The practice's own forms print first, then the providers' uploaded PDFs.
  const pickedForms = inPrintOrder(shelved.filter((form) => selected.has(form.id)));
  const picked = pickedForms.map((form) => form.id);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () =>
    setSelected((current) => {
      const allOn = shown.length > 0 && shown.every((form) => current.has(form.id));
      const next = new Set(current);
      for (const form of shown) {
        if (allOn) next.delete(form.id);
        else next.add(form.id);
      }
      return next;
    });

  const changeShelf = (next: Shelf) => {
    setShelf(next);
    setSelected(new Set());
  };

  const { canCreate } = rowActions;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="ds-h2">Forms</h2>
          <p className="ds-meta mt-0.5">
            Open a form to fill it with a client’s details and download it, or tick several to
            download them as one PDF or keep them as a pack.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DsButton className="max-sm:min-h-[44px]" onClick={onOpenLetterhead}>
            Letterhead
          </DsButton>
          {canCreate && (
            <>
              <DsButton className="max-sm:min-h-[44px]" onClick={onUploadForm}>
                <Upload className="h-4 w-4" aria-hidden="true" />
                Upload a form
              </DsButton>
              <DsButton variant="primary" className="max-sm:min-h-[44px]" onClick={onBuildForm}>
                Build a form
              </DsButton>
            </>
          )}
        </div>
      </div>

      {uploadsError && !error && (
        <div role="alert" className="ds-notice attn flex-wrap">
          <span className="grow">
            The uploaded PDFs could not load, so only the forms built here are listed.
          </span>
          {onRetryUploads && (
            <DsButton size="sm" onClick={onRetryUploads}>
              Try again
            </DsButton>
          )}
        </div>
      )}

      {packs}

      {error ? (
        <ErrorState title="Unable to load forms" onRetry={onRetry} details={error} />
      ) : (
        <section className="ds-card overflow-hidden" aria-label="Forms">
          <div className="ds-toolbar flex-wrap">
            <input
              type="search"
              className="ds-input h-11 w-full sm:h-[38px] sm:w-[280px]"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search forms"
              aria-label="Search forms"
            />
            {archivedCount > 0 &&
              (
                [
                  ['current', 'In use'],
                  ['archived', `Archived (${archivedCount})`],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={onShelf === value}
                  className={`ds-chip min-h-[44px] sm:min-h-0 ${onShelf === value ? 'on' : ''}`}
                  onClick={() => changeShelf(value)}
                >
                  {label}
                </button>
              ))}
            <span className="grow" />
            {!loading && (
              <span className="ds-meta">
                {shelved.length} {shelved.length === 1 ? 'form' : 'forms'}
              </span>
            )}
          </div>

          {loading ? (
            <div className="space-y-2 p-4" aria-label="Loading forms">
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className="h-10 w-full" />
              ))}
            </div>
          ) : shown.length > 0 ? (
            <FormsTable
              forms={shown}
              selected={selected}
              onToggle={toggle}
              onToggleAll={toggleAll}
              {...rowActions}
            />
          ) : (
            <DsState
              icon={<FileText className="h-5 w-5" />}
              title={
                shelved.length > 0
                  ? 'No forms match your search'
                  : onShelf === 'archived'
                    ? 'No archived forms'
                    : 'No forms yet'
              }
              action={
                shelved.length > 0 ? (
                  <DsButton onClick={() => setSearch('')}>Clear the search</DsButton>
                ) : canCreate && onShelf === 'current' ? (
                  <DsButton variant="primary" onClick={onBuildForm}>
                    Build a form
                  </DsButton>
                ) : undefined
              }
            >
              {shelved.length > 0
                ? undefined
                : onShelf === 'current'
                  ? 'Forms you build or upload appear here, ready to fill with a client’s details.'
                  : undefined}
            </DsState>
          )}
        </section>
      )}

      {picked.length > 0 && (
        <div
          className="ds-notice dark sticky bottom-4 z-10 flex-wrap shadow-lg"
          role="region"
          aria-label="Selected forms"
        >
          <b className="max-sm:w-full">
            {picked.length} {picked.length === 1 ? 'form' : 'forms'} selected
          </b>
          <span className="grow max-sm:hidden" />
          <DsButton
            size="sm"
            variant="ghost"
            className="text-white hover:bg-white/10 hover:text-white"
            onClick={() => setSelected(new Set())}
          >
            Clear
          </DsButton>
          {savePack && picked.length >= 2 && (
            <DsButton
              size="sm"
              className="border-white/50 text-white hover:border-white hover:bg-white/10 hover:text-white"
              onClick={() => setPacking(true)}
            >
              Save as a pack
            </DsButton>
          )}
          <DsButton
            size="sm"
            className="border-white/50 text-white hover:border-white hover:bg-white/10 hover:text-white"
            onClick={() => onOpenSeveral(picked, true)}
          >
            Fill with a client’s details
          </DsButton>
          <DsButton size="sm" variant="primary" onClick={() => onOpenSeveral(picked, false)}>
            Preview and download
          </DsButton>
        </div>
      )}

      {packing && savePack && (
        <Suspense fallback={null}>
          <SavePackDialog
            forms={pickedForms}
            save={savePack}
            onClose={() => setPacking(false)}
            onSaved={(pack) => {
              setPacking(false);
              setSelected(new Set());
              toast.success('Pack saved', {
                description: `“${pack.name}” opens its ${pack.formIds.length} forms together, at the top of this page.`,
              });
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
