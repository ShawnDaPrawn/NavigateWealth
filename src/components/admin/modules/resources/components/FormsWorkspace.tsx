/**
 * The form builder workspace: the list of forms and letters, the pre-fill
 * flow, and the block-based builder, which opens as a page of its own
 * (?build=form, ?build=letter or ?build=<form id>).
 *
 * It is self-contained so it can be mounted anywhere: it lives in the
 * Compliance module's "Form builder" tab. It was the "Forms & documents" tab of
 * Resources until 2026-11.
 */

import React, { useState, useMemo, useCallback, useEffect, useRef, Suspense } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '../../../../ui/button';
import { Badge } from '../../../../ui/badge';
import { Label } from '../../../../ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';

import { Printer, Scale, Loader2, MoreHorizontal, Users, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';

import { useResources } from '../hooks/useResources';
import { FormDefinition } from '../types';
import { generatePreviewData, getCategoryColor } from '../utils';
import { LEGAL_DOCUMENTS } from '../legal-constants';
import { api } from '../../../../../utils/api';
import { useCurrentUserPermissions } from '../../personnel';
import { DsButton, ErrorState, useConfirm } from '../../../layout/page';
import { FormsFilterBar } from './FormsFilterBar';
import { FormsList } from './FormsList';
import { BackLink } from './BackLink';
import { BreadcrumbTrail } from './BreadcrumbTrail';

// Heavy pieces load only when they are opened.
const FormBuilder = React.lazy(() =>
  import('../builder/FormBuilder').then((m) => ({ default: m.FormBuilder })),
);
const PdfTemplateViewer = React.lazy(() =>
  import('../PdfTemplateViewer').then((m) => ({ default: m.PdfTemplateViewer })),
);
const DynamicFormRenderer = React.lazy(() => import('./DynamicFormRenderer'));
const LetterRenderer = React.lazy(() =>
  import('./LetterRenderer').then((m) => ({ default: m.LetterRenderer })),
);
const ClientConsentForm = React.lazy(() => import('../forms/ClientConsentForm'));
const ClientPicker = React.lazy(() =>
  import('../../../../shared/ClientPicker').then((m) => ({ default: m.ClientPicker })),
);

function LazyFallback() {
  return (
    <div className="flex items-center justify-center py-12">
      <Loader2 className="h-6 w-6 animate-spin text-purple-600" />
    </div>
  );
}

interface SelectedClient {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  idNumber?: string;
  profile?: Record<string, unknown>;
}

/** Brings the builder to the top of the screen when it opens below a module header. */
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

export function FormsWorkspace({
  rootLabel = 'Form builder',
}: {
  /** The first step of the breadcrumb, after the module name. */
  rootLabel?: string;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    forms,
    filteredForms,
    error: formsError,
    categories,
    clientTypes,
    loading,
    filters,
    updateFilters,
    deleteResource,
    duplicateResource,
    updateResource,
    refresh,
  } = useResources();

  const { canDo } = useCurrentUserPermissions();
  const canCreate = canDo('resources', 'create');
  const canDelete = canDo('resources', 'delete');
  const canEdit = canDo('resources', 'edit');

  // ---- UI State ----
  // The form builder is a page of its own, in the address:
  // ?build=form (new form), ?build=letter (compose letter) or ?build=<form id>.
  const buildParam = searchParams.get('build');
  const formToEdit =
    buildParam && buildParam !== 'form' && buildParam !== 'letter'
      ? (forms.find((f) => f.id === buildParam) ?? null)
      : null;
  const isBuilderMode =
    buildParam === 'form' || buildParam === 'letter' || (!!buildParam && !!formToEdit);
  const builderMode: 'form' | 'letter' =
    buildParam === 'letter' || formToEdit?.category === 'Letters' ? 'letter' : 'form';
  const builderNotFound = !!buildParam && !isBuilderMode && !loading && !formsError;
  const setBuildParam = useCallback(
    (value: string | null) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set('build', value);
        else next.delete('build');
        return next;
      });
    },
    [setSearchParams],
  );
  const [seedingLegal, setSeedingLegal] = useState(false);

  // ---- Preview & Pre-fill State ----
  const [showPdfTemplate, setShowPdfTemplate] = useState(false);
  const [previewingForms, setPreviewingForms] = useState<FormDefinition[]>([]);
  const [currentPreviewIndex, setCurrentPreviewIndex] = useState(0);
  const [prefillClient, setPrefillClient] = useState<SelectedClient | null>(null);
  const [showPrefillDialog, setShowPrefillDialog] = useState(false);

  // ---- Multi-select State ----
  const [selectedFormIds, setSelectedFormIds] = useState<Set<string>>(new Set());
  const [isSelectMode, setIsSelectMode] = useState(false);

  // ---- Delete confirmation ----
  const { confirm, confirmDialog } = useConfirm();

  // ============================================================================
  // HANDLERS
  // ============================================================================

  /** Generate pre-fill data from selected client */
  const getPrefillData = useCallback(() => {
    if (!prefillClient) return generatePreviewData();

    const profile = prefillClient.profile || {};
    // These nested sections are loosely typed ({}); read them as string records.
    const pi = (profile.personalInformation || {}) as Record<string, string | undefined>;
    const contact = (profile.contactInformation || {}) as Record<string, string | undefined>;
    const addr = (profile.residentialAddress || {}) as Record<string, string | undefined>;

    return generatePreviewData(
      {
        firstName: prefillClient.firstName,
        lastName: prefillClient.lastName,
        email: prefillClient.email,
        idNumber: prefillClient.idNumber || pi.idNumber || pi.passportNumber || '',
        profile: {
          dateOfBirth: pi.dateOfBirth || '',
          gender: pi.gender || '',
          maritalStatus: pi.maritalStatus || '',
          phone: contact.cellphone || contact.phone || '',
          address: addr.streetAddress
            ? `${addr.streetAddress}, ${addr.suburb || ''}, ${addr.city || ''}, ${addr.postalCode || ''}`
            : '',
        },
      },
      {
        name: '', // Adviser data could be loaded separately
        email: '',
        phone: '',
        title: '',
        licenseNumber: '',
      },
    );
  }, [prefillClient]);

  /** Open pre-fill dialog for one or more forms */
  const handlePrefill = useCallback((formsToFill: FormDefinition[]) => {
    setPreviewingForms(formsToFill);
    setCurrentPreviewIndex(0);
    setShowPrefillDialog(true);
  }, []);

  /** Confirm pre-fill and open viewer */
  const handleConfirmPrefill = useCallback(() => {
    setShowPrefillDialog(false);
    setShowPdfTemplate(true);
  }, []);

  /** Quick preview without pre-fill (empty data) */
  const handleQuickPreview = useCallback((form: FormDefinition) => {
    setPrefillClient(null);
    setPreviewingForms([form]);
    setCurrentPreviewIndex(0);
    setShowPdfTemplate(true);
  }, []);

  /** Open demo consent form */
  const openDemo = useCallback(() => {
    setPrefillClient(null);
    setPreviewingForms([
      {
        id: 'demo_consent',
        name: 'Client Consent Form (Demo)',
        category: 'Demo',
        description: 'Demo template',
        version: '1.0',
        lastUpdated: 'N/A',
        downloads: 0,
        size: '0',
        isPopular: false,
        fields: [],
        clientTypes: [],
        renderer: 'custom',
        previewComponent: ClientConsentForm,
      },
    ]);
    setCurrentPreviewIndex(0);
    setShowPdfTemplate(true);
  }, []);

  /** Handle form edit */
  const handleEdit = useCallback(
    (form: FormDefinition) => {
      setBuildParam(form.id);
    },
    [setBuildParam],
  );

  /** Handle form delete (confirm first) */
  const handleDelete = async (form: FormDefinition) => {
    const ok = await confirm({
      title: 'Delete form template',
      description: `This permanently deletes the “${form.name}” template. This action cannot be undone.`,
      confirmLabel: 'Delete template',
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteResource(form.id);
    } catch (error: unknown) {
      console.error('[FormsWorkspace] Delete error:', error);
      toast.error('Delete failed', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  };

  /** Toggle form selection */
  const toggleFormSelection = useCallback((formId: string) => {
    setSelectedFormIds((prev) => {
      const next = new Set(prev);
      if (next.has(formId)) {
        next.delete(formId);
      } else {
        next.add(formId);
      }
      return next;
    });
  }, []);

  /** Select / deselect all visible forms */
  const toggleSelectAll = useCallback(() => {
    if (selectedFormIds.size === filteredForms.length) {
      setSelectedFormIds(new Set());
    } else {
      setSelectedFormIds(new Set(filteredForms.map((f) => f.id)));
    }
  }, [filteredForms, selectedFormIds]);

  /** Pre-fill selected forms */
  const handlePrefillSelected = useCallback(() => {
    const selected = filteredForms.filter((f) => selectedFormIds.has(f.id));
    if (selected.length === 0) {
      toast.error('No forms selected');
      return;
    }
    handlePrefill(selected);
  }, [filteredForms, selectedFormIds, handlePrefill]);

  /** Seed legal documents */
  const handleSeedLegalDocuments = async () => {
    setSeedingLegal(true);
    try {
      const result = await api.post<{ seeded?: number; skipped?: number; total?: number }>(
        '/resources/legal/seed',
        { documents: LEGAL_DOCUMENTS },
      );
      const { seeded = 0, skipped = 0, total = 0 } = result;

      if (seeded > 0) {
        toast.success(`${seeded} legal document${seeded !== 1 ? 's' : ''} created`, {
          description:
            skipped > 0
              ? `${skipped} already existed and were skipped.`
              : `All ${total} templates are now available.`,
        });
        refresh();
      } else {
        toast.info('All legal documents already exist', {
          description: `${skipped} document${skipped !== 1 ? 's' : ''} were already seeded.`,
        });
      }
    } catch (error: unknown) {
      console.error('[FormsWorkspace] Legal seed error:', error);
      toast.error('Failed to seed legal documents', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      setSeedingLegal(false);
    }
  };

  // ============================================================================
  // DERIVED STATE
  // ============================================================================

  const currentPreviewForm = previewingForms[currentPreviewIndex] || null;
  const hasMultiplePreviews = previewingForms.length > 1;

  /** Category counts for filter badges */
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    filteredForms.forEach((f) => {
      counts[f.category] = (counts[f.category] || 0) + 1;
    });
    return counts;
  }, [filteredForms]);

  // ============================================================================
  // BUILDER MODE
  // ============================================================================

  if (builderNotFound) {
    return (
      <div className="flex flex-col gap-4">
        <BreadcrumbTrail
          trail={[{ label: rootLabel, onClick: () => setBuildParam(null) }, { label: 'Not found' }]}
        />
        <BackLink label="Back to forms" onClick={() => setBuildParam(null)} />
        <ErrorState
          title="Form template not found"
          description="It may have been deleted, or the link is out of date."
        />
      </div>
    );
  }

  if (buildParam && !isBuilderMode && formsError) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink label="Back to forms" onClick={() => setBuildParam(null)} />
        <ErrorState
          title="Unable to open the form template"
          onRetry={() => void refresh()}
          details={formsError}
        />
      </div>
    );
  }

  if (isBuilderMode) {
    return (
      <Suspense fallback={<LazyFallback />}>
        <BreadcrumbTrail
          trail={[
            { label: rootLabel, onClick: () => setBuildParam(null) },
            {
              label:
                formToEdit?.name ??
                (builderMode === 'letter' ? 'Compose letter' : 'Build new form'),
            },
          ]}
        />
        <ScrollToTop>
          <FormBuilder
            key={buildParam ?? 'builder'}
            initialData={
              (formToEdit ?? undefined) as unknown as Record<string, unknown> | undefined
            }
            mode={builderMode}
            onBack={() => {
              setBuildParam(null);
              refresh();
            }}
            onSave={() => {
              refresh();
            }}
          />
        </ScrollToTop>
      </Suspense>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* PDF Template Viewer (supports multi-form navigation) */}
      <Suspense fallback={<LazyFallback />}>
        <PdfTemplateViewer
          open={showPdfTemplate}
          onOpenChange={(open) => {
            setShowPdfTemplate(open);
            if (!open) {
              setPreviewingForms([]);
              setCurrentPreviewIndex(0);
            }
          }}
          title={
            hasMultiplePreviews
              ? `${currentPreviewForm?.name || 'Form'} (${currentPreviewIndex + 1} of ${previewingForms.length})`
              : currentPreviewForm?.name || 'Form Preview'
          }
          isLetter={currentPreviewForm?.renderer === 'letter'}
          letterMeta={
            currentPreviewForm?.renderer === 'letter' ? currentPreviewForm.letterMeta : undefined
          }
          letterBlocks={
            currentPreviewForm?.renderer === 'letter' ? currentPreviewForm.blocks : undefined
          }
        >
          {/* Multi-form navigation bar */}
          {hasMultiplePreviews && (
            <div className="flex items-center gap-2 mb-4 p-2 bg-gray-50 rounded-lg border border-gray-200">
              {previewingForms.map((f, idx) => (
                <button
                  key={f.id}
                  onClick={() => setCurrentPreviewIndex(idx)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    idx === currentPreviewIndex
                      ? 'bg-white shadow-sm text-gray-900 border border-gray-200'
                      : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  {f.name}
                </button>
              ))}
            </div>
          )}

          {/* Render current form */}
          {currentPreviewForm?.renderer === 'dynamic' ? (
            <DynamicFormRenderer
              data={getPrefillData()}
              blocks={currentPreviewForm.blocks}
              formName={currentPreviewForm.name}
            />
          ) : currentPreviewForm?.renderer === 'letter' ? (
            <LetterRenderer
              data={getPrefillData()}
              blocks={currentPreviewForm.blocks}
              formName={currentPreviewForm.name}
              letterMeta={currentPreviewForm.letterMeta}
            />
          ) : currentPreviewForm?.renderer === 'custom' && currentPreviewForm.previewComponent ? (
            <currentPreviewForm.previewComponent
              data={getPrefillData()}
              blocks={currentPreviewForm.blocks}
            />
          ) : null}
        </PdfTemplateViewer>
      </Suspense>

      <BreadcrumbTrail trail={[{ label: rootLabel }]} />
      {/* Header Row: title + primary actions */}
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="ds-h2">Forms and letters</h2>
          <p className="ds-meta mt-0.5">
            Build forms and letters on the Navigate Wealth letterhead, then pre-fill them with a
            client&apos;s details.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Primary actions */}
          {canCreate && (
            <div className="contents">
              <DsButton onClick={() => setBuildParam('letter')}>Compose letter</DsButton>
              <DsButton variant="primary" onClick={() => setBuildParam('form')}>
                Build new form
              </DsButton>
            </div>
          )}

          {/* Secondary actions menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <DsButton variant="ghost" aria-label="More actions">
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </DsButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={openDemo}>
                <Printer className="h-4 w-4 mr-2" />
                View demo template
              </DropdownMenuItem>
              {canCreate && (
                <div className="contents">
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={handleSeedLegalDocuments} disabled={seedingLegal}>
                    {seedingLegal ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Scale className="h-4 w-4 mr-2" />
                    )}
                    {seedingLegal ? 'Seeding...' : 'Seed legal documents'}
                  </DropdownMenuItem>
                </div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Filter Bar */}
      <FormsFilterBar
        categories={categories}
        clientTypes={clientTypes}
        filters={filters}
        updateFilters={updateFilters}
        isSelectMode={isSelectMode}
        setIsSelectMode={setIsSelectMode}
        setSelectedFormIds={setSelectedFormIds}
      />
      {/* Selection action bar */}
      {isSelectMode && selectedFormIds.size > 0 && (
        <div className="ds-notice dark" role="status">
          <b>{selectedFormIds.size} selected</b>
          <span className="grow" />
          <DsButton size="sm" onClick={toggleSelectAll}>
            {selectedFormIds.size === filteredForms.length ? 'Deselect all' : 'Select all'}
          </DsButton>
          <DsButton size="sm" variant="primary" onClick={handlePrefillSelected}>
            Pre-fill selected
          </DsButton>
        </div>
      )}

      {/* Forms List — a failed load is an error, not "No forms available" */}
      {formsError ? (
        <ErrorState
          title="Unable to load forms"
          onRetry={() => void refresh()}
          details={formsError}
        />
      ) : (
        <FormsList
          filteredForms={filteredForms}
          loading={loading}
          filters={filters}
          updateFilters={updateFilters}
          isSelectMode={isSelectMode}
          selectedFormIds={selectedFormIds}
          toggleFormSelection={toggleFormSelection}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
          categoryCounts={categoryCounts}
          handleQuickPreview={handleQuickPreview}
          handlePrefill={handlePrefill}
          handleEdit={handleEdit}
          handleDelete={handleDelete}
          duplicateResource={duplicateResource}
          updateResource={updateResource}
        />
      )}

      {/* ============================================================ */}
      {/* PRE-FILL CLIENT PICKER DIALOG */}
      {/* ============================================================ */}
      <Dialog open={showPrefillDialog} onOpenChange={setShowPrefillDialog}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              Pre-fill with client data
            </DialogTitle>
            <DialogDescription>
              Select a client to populate form fields with their information.
              {previewingForms.length > 1 && (
                <span className="font-medium text-foreground">
                  {' '}
                  All {previewingForms.length} selected forms will be pre-filled.
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Selected forms summary */}
            <div>
              <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2 block">
                Forms to pre-fill ({previewingForms.length})
              </Label>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {previewingForms.map((f) => (
                  <div key={f.id} className="flex items-center gap-2 text-sm py-1">
                    <ChevronRight className="h-3 w-3 text-muted-foreground shrink-0" />
                    <span className="truncate">{f.name}</span>
                    <Badge
                      variant="secondary"
                      className={`text-[10px] px-1.5 py-0 h-5 shrink-0 ${getCategoryColor(f.category)}`}
                    >
                      {f.category}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>

            {/* Client search */}
            <div>
              <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2 block">
                Client
              </Label>
              <Suspense fallback={<LazyFallback />}>
                <ClientPicker selectedClient={prefillClient} onSelect={setPrefillClient} />
              </Suspense>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowPrefillDialog(false)}>
              Cancel
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setPrefillClient(null);
                handleConfirmPrefill();
              }}
            >
              Preview empty
            </Button>
            <Button onClick={handleConfirmPrefill} disabled={!prefillClient}>
              <Users className="h-4 w-4 mr-2" />
              Pre-fill
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {confirmDialog}
    </div>
  );
}

export default FormsWorkspace;
