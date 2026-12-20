/**
 * The practice's forms, as three pages in the address:
 *
 * - the forms page, listing every form (no parameter): the ones built here
 *   and the PDFs uploaded as a provider made them;
 * - a form's own page, to fill and download it, or several forms together,
 *   built or uploaded (?form=<id>, or ids joined by commas; &fill=client opens
 *   ready to pick a client). An uploaded PDF alone has a page of its own;
 * - a pack's page: a named set of forms opened together, as a form's page
 *   opens several (?pack=<id>, &fill=client too);
 * - an uploaded PDF's boxes, linked to the client record (?link=<id>);
 * - the firm's letterhead, blank, to download (?letterhead=everyday or
 *   ?letterhead=legal), where a letter is composed from;
 * - the builder, where a form is made or changed (?build=form, ?build=letter
 *   or ?build=<id>). Leaving it saves the changes and opens the form's page,
 *   a new form's too; a letter left unsaved returns to the letterhead.
 *
 * It is self-contained so it can be mounted anywhere: it lives in the
 * Compliance module's Forms tab. It was the "Forms & documents" tab of
 * Resources until 2026-11.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'react-router';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { useResources } from '../hooks/useResources';
import { useUploadedForms } from '../hooks/useUploadedForms';
import { useFormPacks } from '../hooks/useFormPacks';
import type { FormPack } from '../api';
import type { FormDefinition } from '../types';
import { useCurrentUserPermissions } from '../../personnel';
import { ErrorState, useConfirm } from '../../../layout/page';
import { BackLink } from './BackLink';
import { BreadcrumbTrail } from './BreadcrumbTrail';
import { FormsLibrary } from './library/FormsLibrary';
import { FormView } from './library/FormView';
import { PacksList } from './library/PacksList';
import { isLibraryForm, isUploaded, parseIds, VIEW_PARAM } from './library/formLibrary';
import { letterheadVersion } from '../templates/letterheadParticulars';
import type { SavedForm } from '../builder/FormBuilder';

const UploadedFormView = React.lazy(() =>
  import('./library/UploadedFormView').then((m) => ({ default: m.UploadedFormView })),
);
const LinkBoxesView = React.lazy(() =>
  import('./library/LinkBoxesView').then((m) => ({ default: m.LinkBoxesView })),
);
const UploadFormDialog = React.lazy(() =>
  import('./library/UploadFormDialog').then((m) => ({ default: m.UploadFormDialog })),
);
const EditPackDialog = React.lazy(() =>
  import('./library/EditPackDialog').then((m) => ({ default: m.EditPackDialog })),
);
const LetterheadView = React.lazy(() =>
  import('./library/LetterheadView').then((m) => ({ default: m.LetterheadView })),
);

// The builder is heavy: it loads only when it is opened.
const FormBuilder = React.lazy(() =>
  import('../builder/FormBuilder').then((m) => ({ default: m.FormBuilder })),
);

function LazyFallback() {
  return (
    <div className="flex items-center justify-center py-12">
      <Loader2 className="h-6 w-6 animate-spin text-nw-violet" aria-label="Loading" />
    </div>
  );
}

/** Brings a page to the top of the screen when it opens below a module header. */
function ScrollToTop({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  return (
    <div ref={ref} className="scroll-mt-[60px]">
      {children}
    </div>
  );
}

/** The address keys this workspace owns; each page sets the ones it needs. */
type Place = Partial<Record<'build' | 'form' | 'fill' | 'link' | 'pack' | 'letterhead', string>>;

/** A page that could not open what its address asks for: the way back, and why. */
function NotOpened({
  rootLabel,
  crumb,
  onHome,
  children,
}: {
  rootLabel: string;
  crumb: string;
  onHome: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <BreadcrumbTrail trail={[{ label: rootLabel, onClick: onHome }, { label: crumb }]} />
      <BackLink label="Back to forms" onClick={onHome} />
      {children}
    </div>
  );
}

export function FormsWorkspace({
  rootLabel = 'Forms',
}: {
  /** The first step of the breadcrumb, after the module name. */
  rootLabel?: string;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { forms, error, loading, deleteResource, duplicateResource, updateResource, refresh } =
    useResources();
  const uploads = useUploadedForms();
  const packs = useFormPacks();
  const [uploading, setUploading] = useState(false);
  const [editingPack, setEditingPack] = useState<FormPack | null>(null);

  const { canDo } = useCurrentUserPermissions();
  const canCreate = canDo('resources', 'create');
  const canDelete = canDo('resources', 'delete');
  const canEdit = canDo('resources', 'edit');
  const { confirm, confirmDialog } = useConfirm();

  const library = useMemo(
    () => [...forms.filter(isLibraryForm), ...uploads.forms],
    [forms, uploads.forms],
  );
  // Both lists are in, so a form missing from them is gone, not still loading.
  const formsReady = !loading && !uploads.loading && !error && !uploads.error;

  const go = useCallback(
    (place: Place) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        for (const key of ['build', VIEW_PARAM, 'fill', 'link', 'pack', 'letterhead']) {
          next.delete(key);
        }
        for (const [key, value] of Object.entries(place)) if (value) next.set(key, value);
        return next;
      });
    },
    [setSearchParams],
  );
  const home = useCallback(() => go({}), [go]);

  // ---- The builder: ?build=form, ?build=letter or ?build=<form id> ----
  const buildParam = searchParams.get('build');

  // The builder has saved what it changed: the list is read again before its
  // page opens, so the page shows the form as saved, a new one included. A new
  // letter left unsaved goes back to the letterhead it was composed from.
  const leaveBuilder = useCallback(
    async (saved?: SavedForm) => {
      if (saved) await refresh();
      go(
        saved && isLibraryForm(saved)
          ? { [VIEW_PARAM]: saved.id }
          : !saved && buildParam === 'letter'
            ? { letterhead: 'legal' }
            : {},
      );
    },
    [go, refresh, buildParam],
  );
  const formToEdit =
    buildParam && buildParam !== 'form' && buildParam !== 'letter'
      ? (forms.find((f) => f.id === buildParam) ?? null)
      : null;
  const isBuilderMode =
    buildParam === 'form' || buildParam === 'letter' || (!!buildParam && !!formToEdit);
  const builderMode: 'form' | 'letter' =
    buildParam === 'letter' || formToEdit?.category === 'Letters' ? 'letter' : 'form';

  // ---- A form's page: ?form=<id>[,<id>…] ----
  const viewParam = searchParams.get(VIEW_PARAM);
  const viewIds = useMemo(() => parseIds(viewParam), [viewParam]);
  const viewing = useMemo(
    () =>
      viewIds.flatMap((id) => {
        const form = library.find((f) => f.id === id);
        return form ? [form] : [];
      }),
    [library, viewIds],
  );

  // ---- Row actions ----
  const setArchived = async (form: FormDefinition, archived: boolean) => {
    if (isUploaded(form)) {
      try {
        await uploads.setArchived(form.id, archived);
        toast.success(archived ? 'Form archived' : 'Form restored');
      } catch (err: unknown) {
        toast.error(
          archived ? 'The form could not be archived' : 'The form could not be restored',
          {
            description: err instanceof Error ? err.message : undefined,
          },
        );
      }
      return;
    }
    try {
      await updateResource(form.id, { status: archived ? 'archived' : 'published' });
    } catch {
      // useResources has already said what went wrong.
    }
  };

  const duplicate = async (form: FormDefinition) => {
    try {
      await duplicateResource(form.id);
    } catch {
      // useResources has already said what went wrong.
    }
  };

  const remove = async (form: FormDefinition) => {
    const ok = await confirm({
      title: 'Delete form',
      description: `This permanently deletes “${form.name}”. It cannot be undone.`,
      confirmLabel: 'Delete form',
      destructive: true,
    });
    if (!ok) return;
    try {
      if (isUploaded(form)) {
        await uploads.remove(form.id);
        toast.success('Form deleted');
      } else {
        await deleteResource(form.id);
      }
    } catch (err: unknown) {
      console.error('[FormsWorkspace] Delete error:', err);
      toast.error('Delete failed', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  const removePack = async (pack: FormPack) => {
    const ok = await confirm({
      title: 'Delete pack',
      description: `This deletes the pack “${pack.name}”. Its forms stay on the forms page.`,
      confirmLabel: 'Delete pack',
      destructive: true,
    });
    if (!ok) return;
    try {
      await packs.remove(pack.id);
      toast.success('Pack deleted');
    } catch (err: unknown) {
      toast.error('The pack could not be deleted', {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  // Renaming a pack or changing its forms: a dialog over the page it opened on.
  const packEditor = editingPack && (
    <Suspense fallback={null}>
      <EditPackDialog
        pack={editingPack}
        forms={library}
        onClose={() => setEditingPack(null)}
        save={(name, formIds) => packs.update(editingPack.id, name, formIds)}
        onSaved={(pack) => {
          setEditingPack(null);
          toast.success('Pack saved', {
            description: `“${pack.name}” opens its ${pack.formIds.length} forms together.`,
          });
        }}
      />
    </Suspense>
  );

  // ============================================================================
  // THE BUILDER
  // ============================================================================

  if (buildParam && !isBuilderMode) {
    if (error) {
      return (
        <div className="flex flex-col gap-4">
          <BackLink label="Back to forms" onClick={home} />
          <ErrorState
            title="Unable to open the form"
            onRetry={() => void refresh()}
            details={error}
          />
        </div>
      );
    }
    if (loading) return <LazyFallback />;
    return (
      <div className="flex flex-col gap-4">
        <BreadcrumbTrail trail={[{ label: rootLabel, onClick: home }, { label: 'Not found' }]} />
        <BackLink label="Back to forms" onClick={home} />
        <ErrorState
          title="Form not found"
          description="It may have been deleted, or the link is out of date."
        />
      </div>
    );
  }

  if (isBuilderMode) {
    return (
      <Suspense fallback={<LazyFallback />}>
        <BreadcrumbTrail
          trail={[
            { label: rootLabel, onClick: home },
            ...(buildParam === 'letter'
              ? [
                  { label: 'Letterhead', onClick: () => go({ letterhead: 'legal' }) },
                  { label: 'Compose letter' },
                ]
              : [{ label: formToEdit?.name ?? 'Build a form' }]),
          ]}
        />
        <ScrollToTop>
          <FormBuilder
            key={buildParam ?? 'builder'}
            initialData={
              (formToEdit ?? undefined) as unknown as Record<string, unknown> | undefined
            }
            mode={builderMode}
            onBack={(saved) => void leaveBuilder(saved)}
            onSave={() => {
              void refresh();
            }}
          />
        </ScrollToTop>
      </Suspense>
    );
  }

  // ============================================================================
  // AN UPLOADED PDF'S BOXES: ?link=<id>
  // ============================================================================

  const linkParam = searchParams.get('link');
  if (linkParam) {
    return (
      <ScrollToTop>
        <Suspense fallback={<LazyFallback />}>
          <LinkBoxesView
            key={linkParam}
            form={uploads.forms.find((form) => form.id === linkParam)}
            loading={uploads.loading}
            error={uploads.error}
            onRetry={() => void uploads.refresh()}
            canEdit={canEdit}
            rootLabel={rootLabel}
            save={uploads.link}
            onBack={() => go({ [VIEW_PARAM]: linkParam })}
            onHome={home}
          />
        </Suspense>
      </ScrollToTop>
    );
  }

  // ============================================================================
  // THE LETTERHEAD: ?letterhead=everyday or ?letterhead=legal
  // ============================================================================

  const letterheadParam = searchParams.get('letterhead');
  if (letterheadParam !== null) {
    return (
      <ScrollToTop>
        <Suspense fallback={<LazyFallback />}>
          <LetterheadView
            version={letterheadVersion(letterheadParam)}
            rootLabel={rootLabel}
            canCompose={canCreate}
            onVersion={(version) => go({ letterhead: version })}
            onCompose={() => go({ build: 'letter' })}
            onBack={home}
          />
        </Suspense>
      </ScrollToTop>
    );
  }

  // ============================================================================
  // A PACK'S PAGE: ?pack=<id>
  // ============================================================================

  const packParam = searchParams.get('pack');
  if (packParam) {
    const pack = packs.packs.find((p) => p.id === packParam);
    const inPack = pack
      ? pack.formIds.flatMap((id) => {
          const form = library.find((f) => f.id === id);
          return form ? [form] : [];
        })
      : [];
    const short = !!pack && inPack.length < pack.formIds.length;
    // As on a form's page, every form opens at once, or the page says why not.
    if (packs.loading || (short && (loading || uploads.loading))) return <LazyFallback />;
    const failed = packs.error ?? (short ? (error ?? uploads.error) : null);
    if (failed) {
      return (
        <NotOpened rootLabel={rootLabel} crumb="Could not load" onHome={home}>
          <ErrorState
            title={
              packs.error || inPack.length === 0
                ? 'Unable to open the pack'
                : 'Not every form in the pack could load'
            }
            description={
              packs.error || inPack.length === 0
                ? undefined
                : 'The forms open together only once every one of them has loaded, so the PDF is not missing any.'
            }
            onRetry={() => {
              void packs.refresh();
              void refresh();
              void uploads.refresh();
            }}
            details={failed}
          />
        </NotOpened>
      );
    }
    if (!pack || inPack.length === 0) {
      return (
        <NotOpened rootLabel={rootLabel} crumb={pack?.name ?? 'Not found'} onHome={home}>
          <ErrorState
            title={pack ? 'None of the pack’s forms is on the forms page' : 'Pack not found'}
            description={
              pack
                ? 'Its forms have been deleted. Delete the pack from the forms page.'
                : packs.truncated
                  ? `Only the first ${packs.packs.length} packs by name could be read, and it is not among them. Delete packs no longer used, then try again.`
                  : 'It may have been deleted, or the link is out of date.'
            }
          />
        </NotOpened>
      );
    }
    return (
      <>
        <ScrollToTop>
          {/* Keyed by its forms, as a form's page is: a pack given other forms
              opens afresh, so Download PDF waits for them to draw. */}
          <FormView
            key={`${pack.id}:${inPack.map((form) => form.id).join(',')}`}
            forms={inPack}
            pack={{
              name: pack.name,
              missing: pack.formIds.length - inPack.length,
              onEdit: canEdit && formsReady ? () => setEditingPack(pack) : undefined,
            }}
            rootLabel={rootLabel}
            canEdit={canEdit}
            startFilling={searchParams.get('fill') === 'client'}
            onBack={home}
            onEdit={(form) => go({ build: form.id })}
          />
        </ScrollToTop>
        {packEditor}
      </>
    );
  }

  // ============================================================================
  // A FORM'S PAGE
  // ============================================================================

  if (viewIds.length > 0) {
    // Every form asked for opens at once: the uploaded PDFs may still be on
    // their way, and the page would otherwise open without them, then again.
    const together = viewing;
    if (together.length < viewIds.length && (loading || uploads.loading)) {
      return <LazyFallback />;
    }
    // A form asked for is missing because a list could not load: say so. Opened
    // without it, the PDF would download without that form and not say why.
    const failed = together.length < viewIds.length ? (error ?? uploads.error) : null;
    if (together.length === 0 || failed) {
      return (
        <NotOpened
          rootLabel={rootLabel}
          crumb={failed ? 'Could not load' : 'Not found'}
          onHome={home}
        >
          {failed ? (
            <ErrorState
              title={
                together.length === 0 ? 'Unable to open the form' : 'Not every form could load'
              }
              description={
                together.length === 0
                  ? undefined
                  : 'The forms open together only once every one of them has loaded, so the PDF is not missing any.'
              }
              onRetry={() => {
                void refresh();
                void uploads.refresh();
              }}
              details={failed}
            />
          ) : (
            <ErrorState
              title="Form not found"
              description="It may have been deleted, or the link is out of date."
            />
          )}
        </NotOpened>
      );
    }
    if (together.length === 1 && isUploaded(together[0])) {
      return (
        <ScrollToTop>
          <Suspense fallback={<LazyFallback />}>
            <UploadedFormView
              key={together[0].id}
              form={together[0]}
              rootLabel={rootLabel}
              canEdit={canEdit}
              startFilling={searchParams.get('fill') === 'client'}
              onBack={home}
              onLinkBoxes={() => go({ link: together[0].id })}
            />
          </Suspense>
        </ScrollToTop>
      );
    }
    return (
      <ScrollToTop>
        <FormView
          key={together.map((form) => form.id).join(',')}
          forms={together}
          rootLabel={rootLabel}
          canEdit={canEdit}
          startFilling={searchParams.get('fill') === 'client'}
          onBack={home}
          onEdit={(form) => go({ build: form.id })}
        />
      </ScrollToTop>
    );
  }

  // ============================================================================
  // THE FORMS PAGE
  // ============================================================================

  return (
    <>
      <BreadcrumbTrail trail={[{ label: rootLabel }]} />
      <FormsLibrary
        forms={library}
        loading={loading || uploads.loading}
        error={error}
        onRetry={() => void refresh()}
        uploadsError={uploads.error}
        onRetryUploads={() => void uploads.refresh()}
        canCreate={canCreate}
        canEdit={canEdit}
        canDelete={canDelete}
        onBuildForm={() => go({ build: 'form' })}
        onOpenLetterhead={() => go({ letterhead: 'everyday' })}
        onUploadForm={() => setUploading(true)}
        onOpen={(form) => go({ [VIEW_PARAM]: form.id })}
        onOpenSeveral={(ids, fill) =>
          go({ [VIEW_PARAM]: ids.join(','), fill: fill ? 'client' : undefined })
        }
        onEdit={(form) => go({ build: form.id })}
        onDuplicate={(form) => void duplicate(form)}
        onSetArchived={(form, archived) => void setArchived(form, archived)}
        onDelete={(form) => void remove(form)}
        savePack={canCreate ? packs.create : undefined}
        packs={
          <PacksList
            packs={packs.packs}
            truncated={packs.truncated}
            forms={library}
            formsReady={formsReady}
            error={packs.error}
            onRetry={() => void packs.refresh()}
            canEdit={canEdit}
            canDelete={canDelete}
            onOpen={(pack, fill) => go({ pack: pack.id, fill: fill ? 'client' : undefined })}
            onEdit={setEditingPack}
            onDelete={(pack) => void removePack(pack)}
          />
        }
      />
      {uploading && (
        <Suspense fallback={null}>
          <UploadFormDialog
            open={uploading}
            onOpenChange={setUploading}
            upload={uploads.upload}
            onUploaded={(template) => {
              const linked = template.fields.filter((field) => field.canonicalKey).length;
              toast.success('Form uploaded', {
                description:
                  template.fields.length === 0
                    ? 'The PDF has no boxes to fill: it prints as it is.'
                    : `${linked} of ${template.fields.length} boxes are linked to the client record.`,
              });
              go({ [VIEW_PARAM]: template.id });
            }}
          />
        </Suspense>
      )}
      {packEditor}
      {confirmDialog}
    </>
  );
}

export default FormsWorkspace;
