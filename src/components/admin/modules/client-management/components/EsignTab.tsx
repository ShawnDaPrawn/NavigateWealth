/**
 * E-Signature Tab (Unified)
 *
 * Uses the SAME wizard flow as the standalone E-Sign module:
 *   Upload -> Recipients -> Prepare Fields -> Send
 *
 * Key differences from standalone:
 *   - Pre-populates the client profile as the first signer (removable)
 *   - Queries envelopes by BOTH client_id AND signer email for consolidated history
 *   - Scoped to a single client's envelope list
 *
 * No forced signer restrictions -- the client is a convenient default, not a mandate.
 *
 * Guidelines:
 *   SS4.1  -- Module structure
 *   SS7    -- Presentation layer (no business logic in UI)
 *   SS8.3  -- Status colour vocabulary, stat card standards
 *   SS8.4  -- Platform-specific constraints (sonner version, contents wrapper)
 *   SS19.1 -- Query keys via centralised registry
 */

import { useState, useMemo, useRef, Suspense } from 'react';
import { Card, CardContent } from '../../../../ui/card';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '../../../../ui/table';
import { Plus, Search, X, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { DocumentSummaryTimeline } from './DocumentSummaryTimeline';
import { DsButton, DsCard, DsState, ErrorState } from '../../../layout/page';
import { logger } from '../../../../../utils/logger';

// ==================== SHARED E-SIGN MODULE IMPORTS ====================
// Through the esign public barrel. (The old note here said direct imports were
// needed to avoid a cycle with the standalone page component -- that stopped
// being true once the module component moved out of index into EsignModule.tsx
// and index became a pure re-export barrel.)

import {
  useEnvelopes,
  esignApi,
  useEnvelopeActions,
  documentStepBlocker,
  EmptyState,
  EnvelopeManagementTableRow,
  EnvelopeDetailsDialog,
  EsignWizardShell,
  ExitWizardDialog,
  canSaveWizardDraft,
  hasUnsavedWizardWork,
  DocumentUploadStep,
  RecipientsStepView,
  PrepareFormStudio,
  attachSignerIndexes,
  signersFromResumedEnvelope,
  toDraftSignerPayload,
  toInviteSignerPayload,
  withRecipientKeys,
  deriveExpiryDays,
  describeDraftDocumentSync,
  syncDraftDocuments,
} from '../../esign';

import type { EsignEnvelope, EsignField, SignerFormData } from './esignTabModel';

import {
  STATUS_FILTER_MAP,
  STATUS_FILTER_OPTIONS,
  type EsignTabProps,
  type StatusFilter,
  type ViewMode,
} from './esignTabModel';
import { EsignTabSkeleton, StepFallback } from './EsignTabChrome';
import { EsignTabDialogs } from './EsignTabDialogs';

// ==================== MAIN COMPONENT ====================

export function EsignTab({ selectedClient }: EsignTabProps) {
  // Data fetching -- passes client email for consolidated cross-origin history
  const { envelopes, loading, error, refetch } = useEnvelopes({
    clientId: selectedClient.id,
    clientEmail: selectedClient.email,
    autoLoad: true,
  });

  const {
    uploadDocument,
    getLastUploadError,
    sendInvites,
    deleteEnvelope,
    voidEnvelope,
    downloadDocument,
    saveFields,
    uploading,
    sending,
    savingFields,
    deleting,
  } = useEnvelopeActions();

  // ==================== VIEW STATE ====================

  const [view, setView] = useState<ViewMode>('list');

  // Wizard state (mirrors standalone module)
  const [wizardData, setWizardData] = useState<{
    files: File[];
    title: string;
    message: string;
    expiryDays: number;
    signers: SignerFormData[];
  }>({
    files: [],
    title: '',
    message: '',
    expiryDays: 30,
    signers: [],
  });

  // Prepare state
  const [activeEnvelope, setActiveEnvelope] = useState<EsignEnvelope | null>(null);
  /** Wizard files already uploaded into the active draft (see draftDocuments.ts). */
  const uploadedFilesRef = useRef<File[]>([]);
  const [documentUrl, setDocumentUrl] = useState<string | null>(null);

  // List view state
  const [selectedEnvelope, setSelectedEnvelope] = useState<EsignEnvelope | null>(null);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [recallDialogOpen, setRecallDialogOpen] = useState(false);
  const [envelopeToDelete, setEnvelopeToDelete] = useState<EsignEnvelope | null>(null);
  const [envelopeToRecall, setEnvelopeToRecall] = useState<EsignEnvelope | null>(null);
  const [recallReason, setRecallReason] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [resumingEnvelopeId, setResumingEnvelopeId] = useState<string | null>(null);
  const [autoPopulateSuggestedFields, setAutoPopulateSuggestedFields] = useState(true);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);

  // ==================== CLIENT CONTEXT ====================
  // Passed to RecipientsManager so the profile's client is auto-added as
  // the first signer (but fully removable -- no forced restriction).
  const clientContext = useMemo(
    () => ({
      id: selectedClient.id,
      firstName: selectedClient.firstName,
      lastName: selectedClient.lastName,
      email: selectedClient.email,
    }),
    [selectedClient.id, selectedClient.firstName, selectedClient.lastName, selectedClient.email],
  );

  const filteredEnvelopes = useMemo(() => {
    let result = envelopes;
    const allowedStatuses = STATUS_FILTER_MAP[statusFilter];
    if (allowedStatuses) {
      result = result.filter((e) => allowedStatuses.includes(e.status));
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      result = result.filter((e) => e.title.toLowerCase().includes(q));
    }
    return result;
  }, [envelopes, statusFilter, searchQuery]);

  const isFiltered = statusFilter !== 'all' || searchQuery.trim().length > 0;

  // ==================== WIZARD HANDLERS ====================

  const handleStartNew = () => {
    setWizardData({ files: [], title: '', message: '', expiryDays: 30, signers: [] });
    // Clear the prepare state too. Without this a previously sent or resumed
    // envelope stays active, and the new wizard's save-as-draft writes its
    // recipients onto that old envelope instead of uploading these files.
    setActiveEnvelope(null);
    setDocumentUrl(null);
    uploadedFilesRef.current = [];
    setView('wizard-upload');
  };

  // The documents step writes straight into wizardData; the shell only enables
  // Continue once `documentStepBlocker` is satisfied, so there is nothing to
  // validate or collect here.
  const handleUploadNext = () => setView('wizard-recipients');

  /** Null once the documents step is complete; otherwise what is still missing. */
  const uploadBlocker = documentStepBlocker({
    files: wizardData.files,
    title: wizardData.title,
    message: wizardData.message,
    expiryDays: wizardData.expiryDays,
  });

  const persistDraftSigners = async (envelopeId: string, options?: { strict?: boolean }) => {
    try {
      // Same payload as the module's wizard (wizardDerivations), so both
      // entry points save kind, phone, SMS opt-in and the recipient key.
      await esignApi.saveDraftSigners(envelopeId, toDraftSignerPayload(wizardData.signers));
    } catch (draftErr) {
      // The exit path drops the local wizard once this resolves, so there a
      // failure has to surface rather than quietly lose the recipients.
      if (options?.strict) throw draftErr;
      logger.warn('Failed to persist draft signers (non-critical):', { error: draftErr });
    }
  };

  /**
   * Upload the staged documents and create the draft envelope, persisting the
   * recipients gathered so far. Shared by "Next: Prepare Fields" and by the
   * save-as-draft path on exit, which is why it does not itself require
   * recipients — only sending does.
   */
  const createDraftEnvelopeFromWizard = async (options?: {
    strict?: boolean;
  }): Promise<EsignEnvelope | null> => {
    if (!wizardData.files || wizardData.files.length === 0) {
      toast.error('No documents found. Please go back and upload a document.');
      return null;
    }

    {
      const primarySystemSigner = wizardData.signers.find((s) => s.isSystemClient && s.clientId);
      const clientId = primarySystemSigner?.clientId || selectedClient.id;

      const result = await uploadDocument({
        files: wizardData.files,
        context: {
          clientId,
          title: wizardData.title,
          message: wizardData.message,
          expiresAt: new Date(
            Date.now() + wizardData.expiryDays * 24 * 60 * 60 * 1000,
          ).toISOString(),
        },
      });

      if (!result || !result.id) {
        // Show the server's reason, not a generic line.
        throw new Error(getLastUploadError() || 'Failed to create envelope');
      }

      setActiveEnvelope(result);
      uploadedFilesRef.current = [...wizardData.files];

      const url = result.document?.url || result.documentUrl;
      if (url) setDocumentUrl(url);

      await persistDraftSigners(result.id, { strict: options?.strict });

      return result;
    }
  };

  /**
   * Write the wizard's current settings, recipients and any newly added
   * documents onto the draft this session already created.
   */
  const updateExistingDraft = async (envelope: EsignEnvelope) => {
    await esignApi.updateDraftSettings(envelope.id, {
      title: wizardData.title,
      message: wizardData.message,
      expiryDays: wizardData.expiryDays,
    });
    await persistDraftSigners(envelope.id, { strict: true });
    const sync = await syncDraftDocuments(envelope.id, wizardData.files, uploadedFilesRef.current);
    uploadedFilesRef.current = [...uploadedFilesRef.current, ...sync.added];
    const note = describeDraftDocumentSync(sync);
    if (note) {
      if (sync.failed.length > 0 || sync.removed.length > 0) toast.warning(note);
      else toast.success(note);
    }
    setActiveEnvelope({ ...envelope, title: wizardData.title, message: wizardData.message });
  };

  const handleRecipientsNext = async () => {
    if (wizardData.signers.length === 0) {
      toast.error('Please add at least one recipient.');
      return;
    }

    // Back from the studio, then Next, used to upload the documents again and
    // open a SECOND draft — the fields already placed stayed on the first.
    // Reuse the draft this session created (as the module's wizard does).
    if (activeEnvelope?.id && activeEnvelope.status === 'draft') {
      try {
        await updateExistingDraft(activeEnvelope);
      } catch (err: unknown) {
        logger.error('Failed to update the existing draft:', err);
        toast.error(err instanceof Error ? err.message : 'Failed to update the draft');
        return;
      }
      setView('prepare');
      return;
    }

    try {
      const result = await createDraftEnvelopeFromWizard();
      if (!result) return;
      toast.success('Document uploaded! Now prepare the form fields.');
      setView('prepare');
    } catch (err: unknown) {
      logger.error('Failed to create envelope:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to upload document');
    }
  };

  // ==================== EXIT GUARD ====================
  // Nothing in the wizard exists on the server until the studio is reached, so
  // closing it used to bin the documents, title and recipients silently.

  const wizardExitState = {
    files: wizardData.files,
    title: wizardData.title,
    message: wizardData.message,
    signers: wizardData.signers,
    hasDraftEnvelope: !!activeEnvelope?.id,
  };

  const requestExitWizard = () => {
    if (hasUnsavedWizardWork(wizardExitState)) {
      setExitDialogOpen(true);
      return;
    }
    discardWizard();
  };

  const discardWizard = () => {
    setExitDialogOpen(false);
    setView('list');
  };

  const handleSaveDraftAndExit = async () => {
    setSavingDraft(true);
    try {
      // An envelope already created for this session is a draft already; the
      // recipients edited since are what still needs writing back.
      if (activeEnvelope?.id) {
        // Step 1 is one Back away from the studio, so the title, message,
        // expiry and documents may have changed since this draft was created.
        await updateExistingDraft(activeEnvelope);
      } else if (!(await createDraftEnvelopeFromWizard({ strict: true }))) {
        return;
      }
      toast.success('Saved as a draft — continue it any time from this tab.');
      setExitDialogOpen(false);
      setView('list');
      refetch();
    } catch (err: unknown) {
      logger.error('Failed to save wizard draft:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to save draft');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSaveFields = async (fields: EsignField[]) => {
    if (!activeEnvelope) return;
    try {
      // `saveFields` reports failure by returning false (it does not throw),
      // so check it — otherwise a rejected save was announced as a success.
      if (!(await saveFields(activeEnvelope.id, fields))) {
        toast.error('Failed to save fields — place at least one field and try again');
        return;
      }
      setActiveEnvelope({ ...activeEnvelope, fields });
      toast.success('Fields saved successfully');
    } catch (err) {
      logger.error('Failed to save esign fields', err);
      toast.error('Failed to save fields');
    }
  };

  const handleSend = async (currentFields?: EsignField[]) => {
    if (!activeEnvelope) return;
    const fieldsToUse = currentFields || activeEnvelope.fields || [];
    try {
      const sent = await sendInvites(activeEnvelope.id, {
        signers: toInviteSignerPayload(wizardData.signers),
        fields: attachSignerIndexes(fieldsToUse, wizardData.signers),
        message: wizardData.message,
        expiryDays: wizardData.expiryDays,
      });
      // sendInvites returns false on failure; ignoring it announced "sent".
      if (!sent) {
        toast.error('The envelope was not sent. Check the recipients and try again.');
        return;
      }

      toast.success('Document sent for signature!');
      setView('list');
      refetch();
    } catch (err: unknown) {
      logger.error('Failed to send:', err);
      toast.error('Failed to send envelope');
    }
  };

  // ==================== RESUME DRAFT (Continue Editing) ====================

  const handleResumePrepare = async (envelope: EsignEnvelope) => {
    if (resumingEnvelopeId) return;
    setResumingEnvelopeId(envelope.id);
    try {
      const fullEnvelope = await esignApi.getEnvelope(envelope.id);
      if (!fullEnvelope || !fullEnvelope.id) throw new Error('Envelope not found');

      let docUrl: string | null = null;
      try {
        const urlResponse = await esignApi.getDocumentUrl(fullEnvelope.id);
        docUrl = urlResponse?.url || null;
      } catch {
        docUrl = fullEnvelope.document?.url || fullEnvelope.documentUrl || null;
      }
      if (!docUrl) {
        toast.error('Could not load the document. The file may have expired.');
        return;
      }

      // Reconstruct signers (real records first, then draft_signers) with the
      // same rules as the module, keys and kinds included.
      const signers: SignerFormData[] = signersFromResumedEnvelope(fullEnvelope);

      setWizardData((prev) => ({
        ...prev,
        // A resumed draft has no local files: nothing to re-upload.
        files: [],
        title: fullEnvelope.title,
        message: fullEnvelope.message || '',
        // The drawer did not restore the expiry, so a resumed draft reset to
        // the 30-day default; the module derives it from the envelope.
        expiryDays: deriveExpiryDays(fullEnvelope.expires_at ?? undefined, Date.now(), 30),
        signers,
      }));
      uploadedFilesRef.current = [];
      setActiveEnvelope(fullEnvelope);
      setDocumentUrl(docUrl);
      setDetailsDialogOpen(false);
      setView('prepare');
      toast.success('Draft loaded -- continue placing fields.');
    } catch (err: unknown) {
      logger.error('Failed to resume draft:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to load draft');
    } finally {
      setResumingEnvelopeId(null);
    }
  };

  // ==================== LIST VIEW HANDLERS ====================

  const handleEnvelopeClick = (envelope: EsignEnvelope) => {
    if (envelope.status === 'draft') {
      handleResumePrepare(envelope);
    } else {
      setSelectedEnvelope(envelope);
      setDetailsDialogOpen(true);
    }
  };

  const handleViewEnvelope = (envelope: EsignEnvelope) => {
    setSelectedEnvelope(envelope);
    setDetailsDialogOpen(true);
  };

  const handleDelete = async () => {
    if (envelopeToDelete) {
      const success = await deleteEnvelope(envelopeToDelete.id);
      if (success) {
        toast.success('Envelope deleted successfully');
        refetch();
      } else {
        toast.error('The envelope was not deleted. Please try again.');
      }
    }
    setDeleteDialogOpen(false);
    setEnvelopeToDelete(null);
  };

  const handleRecall = async () => {
    if (envelopeToRecall) {
      const success = await voidEnvelope(envelopeToRecall.id, recallReason);
      if (success) {
        toast.success('Envelope recalled successfully');
        refetch();
      } else {
        toast.error('The envelope was not recalled. It may already be completed or voided.');
      }
    }
    setRecallDialogOpen(false);
    setEnvelopeToRecall(null);
    setRecallReason('');
  };

  const handleDownload = async (envelope: EsignEnvelope) => {
    await downloadDocument(envelope.id, envelope.title || 'document');
  };

  const handleDialogDownload = (envelopeId: string) => {
    const env = envelopes.find((e) => e.id === envelopeId);
    downloadDocument(envelopeId, env?.title || 'document');
  };

  const handleDialogVoid = async (envelopeId: string, reason: string) => {
    const success = await voidEnvelope(envelopeId, reason);
    if (success) {
      toast.success('Envelope voided successfully');
      setDetailsDialogOpen(false);
      refetch();
    } else {
      toast.error('The envelope was not voided. It may already be completed or voided.');
    }
  };

  const handleDialogSendReminder = async (envelopeId: string) => {
    try {
      const result = await esignApi.sendReminder(envelopeId);
      if (result.totalReminders > 0) {
        toast.success(
          `Reminder sent to ${result.totalReminders} signer${result.totalReminders > 1 ? 's' : ''}`,
        );
      } else {
        toast.info('No pending signers to remind');
      }
    } catch (err) {
      console.error('Failed to send reminder:', err);
      toast.error('Failed to send reminder. Please try again.');
    }
  };

  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
  };

  // ==================== PREPARE VIEW ====================

  if (view === 'prepare' && activeEnvelope) {
    // The studio carries its own toolbar (with the step indicator), so it is
    // rendered bare here — exactly as the standalone module renders it.
    return (
      <div className="h-[70vh] min-h-[32rem] overflow-hidden rounded-xl border border-gray-200">
        <Suspense fallback={<StepFallback />}>
          <PrepareFormStudio
            envelope={activeEnvelope}
            signers={wizardData.signers}
            autoPopulateSuggestedFields={autoPopulateSuggestedFields}
            onBack={() => {
              if (wizardData.files.length > 0) {
                setView('wizard-recipients');
              } else {
                setView('list');
                refetch();
              }
            }}
            onSaveFields={handleSaveFields}
            onSendForSignature={handleSend}
            // Recipient edits made inside the studio used to stay there: the
            // drawer kept sending the list from before the edit.
            onSignersChange={(signers) =>
              setWizardData((prev) => ({ ...prev, signers: withRecipientKeys(signers) }))
            }
            // Settings edited in the studio (title, message, expiry, signing
            // mode) were saved to the draft but the drawer kept its own copy,
            // so the send went out with the old message and expiry.
            onEnvelopeUpdated={(updated) => {
              setActiveEnvelope((prev) => (prev ? { ...prev, ...updated } : updated));
              setWizardData((prev) => ({
                ...prev,
                title: updated.title,
                message: updated.message ?? '',
                expiryDays: deriveExpiryDays(
                  updated.expires_at ?? undefined,
                  Date.now(),
                  prev.expiryDays,
                ),
              }));
            }}
            saving={savingFields}
            sending={sending}
            documentUrl={documentUrl || undefined}
          />
        </Suspense>
      </div>
    );
  }

  // ==================== WIZARD UPLOAD STEP ====================

  if (view === 'wizard-upload') {
    return (
      <EsignWizardShell
        layout="inline"
        step="upload"
        title="Add documents"
        description="Upload the PDFs you want signed, and name the envelope your recipients will see."
        contextLabel={`${selectedClient.firstName} ${selectedClient.lastName}`}
        onExit={requestExitWizard}
        footerHint={uploadBlocker}
        primaryAction={{
          label: 'Next: Add Recipients',
          onClick: handleUploadNext,
          disabled: !!uploadBlocker,
          icon: ArrowRight,
        }}
      >
        <ExitWizardDialog
          open={exitDialogOpen}
          onOpenChange={setExitDialogOpen}
          onSaveDraft={handleSaveDraftAndExit}
          onDiscard={discardWizard}
          canSaveDraft={canSaveWizardDraft(wizardExitState)}
          saving={savingDraft || uploading}
        />
        <Suspense fallback={<StepFallback />}>
          <DocumentUploadStep
            value={{
              files: wizardData.files,
              title: wizardData.title,
              message: wizardData.message,
              expiryDays: wizardData.expiryDays,
            }}
            onChange={(next) => setWizardData((prev) => ({ ...prev, ...next }))}
          />
        </Suspense>
      </EsignWizardShell>
    );
  }

  // ==================== WIZARD RECIPIENTS STEP ====================

  if (view === 'wizard-recipients') {
    return (
      <EsignWizardShell
        layout="inline"
        step="recipients"
        title="Add Recipients"
        description="Who needs to sign these documents, and in what order?"
        contextLabel={`${selectedClient.firstName} ${selectedClient.lastName}`}
        onExit={requestExitWizard}
        footerHint={
          wizardData.signers.length === 0 ? 'Add at least one recipient to continue.' : undefined
        }
        backAction={{ label: 'Back', onClick: () => setView('wizard-upload') }}
        primaryAction={{
          label: 'Next: Prepare Fields',
          onClick: handleRecipientsNext,
          disabled: wizardData.signers.length === 0,
          busy: uploading,
          busyLabel: 'Creating envelope…',
          icon: ArrowRight,
        }}
      >
        <ExitWizardDialog
          open={exitDialogOpen}
          onOpenChange={setExitDialogOpen}
          onSaveDraft={handleSaveDraftAndExit}
          onDiscard={discardWizard}
          canSaveDraft={canSaveWizardDraft(wizardExitState)}
          saving={savingDraft || uploading}
        />
        <Suspense fallback={<StepFallback />}>
          <RecipientsStepView
            signers={wizardData.signers}
            onSignersChange={(signers) =>
              setWizardData((prev) => ({ ...prev, signers: withRecipientKeys(signers) }))
            }
            autoPopulateSuggestedFields={autoPopulateSuggestedFields}
            onAutoPopulateChange={setAutoPopulateSuggestedFields}
            clientContext={clientContext}
            signingMode={activeEnvelope?.signing_mode}
          />
        </Suspense>
      </EsignWizardShell>
    );
  }

  // ==================== LIST VIEW (DEFAULT) ====================

  if (loading) return <EsignTabSkeleton />;

  if (error) {
    return (
      <ErrorState
        title="Couldn't load e-signature documents"
        description="The envelopes sent to this client could not be loaded."
        onRetry={() => void refetch()}
        details={String(error)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header with Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-nw-ink">E-signature documents</h2>
          <p className="mt-0.5 text-sm text-nw-text-3">
            Envelopes sent to {selectedClient.firstName || 'this client'}. New envelope starts one
            with them already added as a signer.
          </p>
        </div>
        <Button size="sm" onClick={handleStartNew}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New envelope
        </Button>
      </div>

      {/* Search & status filter */}
      {envelopes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search
              className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              placeholder="Search documents"
              aria-label="Search envelopes"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 pl-9"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <div role="group" aria-label="Status" className="flex flex-wrap gap-1.5">
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const on = statusFilter === opt.value;
              const statuses = STATUS_FILTER_MAP[opt.value];
              const count = statuses
                ? envelopes.filter((e) => statuses.includes(e.status)).length
                : undefined;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setStatusFilter(opt.value)}
                  className={`inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60 ${
                    on
                      ? 'border-violet-300 bg-nw-violet-50 font-medium text-nw-violet-600'
                      : 'border-gray-300 bg-white text-nw-text-2 hover:text-nw-ink'
                  }`}
                >
                  {opt.value === 'all' ? 'All statuses' : opt.label}
                  {count !== undefined && (
                    <span className="tabular-nums text-nw-text-3">{count}</span>
                  )}
                </button>
              );
            })}
          </div>
          <span className="ml-auto text-sm text-nw-text-3">
            {filteredEnvelopes.length} {filteredEnvelopes.length === 1 ? 'envelope' : 'envelopes'}
            {isFiltered && ` of ${envelopes.length}`}
          </span>
          {isFiltered && (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={clearFilters}>
              Clear
            </Button>
          )}
        </div>
      )}

      {/* Envelopes Table */}
      {envelopes.length === 0 ? (
        <EmptyState
          onUpload={handleStartNew}
          description={`Envelopes sent to ${selectedClient.firstName || 'this client'} for signature will be listed here, with each signer’s progress.`}
        />
      ) : filteredEnvelopes.length === 0 ? (
        <DsCard>
          <DsState
            icon={<Search className="h-5 w-5" />}
            title="No envelopes match your filters"
            action={
              <DsButton onClick={clearFilters} className="mt-1">
                Clear filters
              </DsButton>
            }
          >
            Try another search or status.
          </DsState>
        </DsCard>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Document</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Progress</TableHead>
                  <TableHead>Signers</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead className="text-right pr-4">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredEnvelopes.map((envelope) => (
                  <EnvelopeManagementTableRow
                    key={envelope.id}
                    envelope={envelope}
                    resuming={resumingEnvelopeId === envelope.id}
                    actionsLayout="menu"
                    onRowClick={() => handleEnvelopeClick(envelope)}
                    onView={() => handleViewEnvelope(envelope)}
                    onDownload={() => handleDownload(envelope)}
                    onDelete={() => {
                      setEnvelopeToDelete(envelope);
                      setDeleteDialogOpen(true);
                    }}
                    onRecall={() => {
                      setEnvelopeToRecall(envelope);
                      setRecallDialogOpen(true);
                    }}
                  />
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Signing summaries (design: CM 11 — summaries below the table) */}
      <DocumentSummaryTimeline
        clientId={selectedClient.id}
        title="Signing summaries"
        description="Document summaries for this client: what each batch of signed and uploaded documents was."
      />

      {/* ==================== DIALOGS ==================== */}

      <EnvelopeDetailsDialog
        open={detailsDialogOpen}
        onOpenChange={setDetailsDialogOpen}
        envelope={selectedEnvelope}
        onDownloadDocument={handleDialogDownload}
        onVoidEnvelope={handleDialogVoid}
        onSendReminder={handleDialogSendReminder}
      />

      <EsignTabDialogs
        deleteDialogOpen={deleteDialogOpen}
        setDeleteDialogOpen={setDeleteDialogOpen}
        recallDialogOpen={recallDialogOpen}
        setRecallDialogOpen={setRecallDialogOpen}
        envelopeToDelete={envelopeToDelete}
        envelopeToRecall={envelopeToRecall}
        recallReason={recallReason}
        setRecallReason={setRecallReason}
        deleting={deleting}
        handleDelete={handleDelete}
        handleRecall={handleRecall}
      />
    </div>
  );
}
