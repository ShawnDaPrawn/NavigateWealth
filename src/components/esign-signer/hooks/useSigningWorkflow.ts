/**
 * useSigningWorkflow — the signing workflow's whole state and behaviour: the
 * reading → signing phases, pdf.js loading and page-on-demand rendering, the
 * signer's fields (visibility and required gating from the rule engine,
 * prefills, calculated values), every field handler and its validation, the
 * adopt-once-apply-everywhere signature, the in-progress save, the primary
 * CTA, submission with the ECTA consent, decline, pause, zoom and the
 * attachment upload.
 *
 * Both signing screens consume the same rules, actions and field coordinates.
 * PDF loading, layout and page rendering live in useSigningPdf.
 * Each screen mounts the workflow only for an active signer session.
 */
import { useSigningPdf } from './useSigningPdf';
import { initialZoom, usePageZoom } from './usePageZoom';
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import type { SignerSessionData, SignatureData, SignerField } from '../types';
import { evaluateRuleState, pruneHiddenValues } from '../../../shared/esign/ruleEngine';
import { esignSignerService, uploadAttachmentForSigner } from '../services/esignSignerService';
import { forgetProgress, useInProgressSignatures } from '../useInProgressSignatures';
import { checkFieldText, isoDateOf, typesInPlace } from '../fieldTextRules';
import { useFieldSteps } from './useFieldSteps';
import { isLockedValue, sastIsoDate } from '../../../shared/esign/fieldText';
import { homeAddress } from '../../../utils/pwa/displayMode';

export interface SigningWorkflowProps {
  token: string;
  sessionData: SignerSessionData | null;
  onComplete: () => void;
  onReject: (reason: string) => Promise<string | undefined> | void;
  submitSignature: (
    token: string,
    signatures: SignatureData[],
  ) => Promise<{ success: boolean; error?: string }>;
  /** Asks for a new code when `error` says that the last one no longer counts. */
  onCheckLapsed?: (error?: string) => Promise<void>;
}

export type ActiveSigningProps = SigningWorkflowProps & { sessionData: SignerSessionData };

export interface SigningWorkflowOptions {
  /** False on a phone: text and date fields are asked in the field sheet. */
  typeInPlace?: boolean;
}

/** Keep local state across refreshes but never reuse it for another signing session. */
export function signingSessionKey(token: string, session: SignerSessionData) {
  return JSON.stringify([token, session.envelope_id, session.signer_id]);
}

export type WorkflowPhase = 'reading' | 'signing';

export function useSigningWorkflow(
  { token, sessionData, onComplete, onReject, submitSignature, onCheckLapsed }: ActiveSigningProps,
  options: SigningWorkflowOptions = {},
) {
  // On a phone the Navigator design asks every text and date field in its
  // field sheet instead of typing it in place.
  const typeInPlace = options.typeInPlace ?? true;
  // ── Phase: reading vs signing ──────────────────────────────────────────
  // We always start in 'reading' so the signer sees the document first
  // before any fields are interactive. They cross the threshold by tapping
  // the single bottom-bar CTA.
  const [phase, setPhase] = useState<WorkflowPhase>('reading');

  // ── Zoom: fitted on a phone once the PDF's page size is known (usePageZoom) ──
  const [zoom, setZoom] = useState(initialZoom);

  // ── Submission / dialogs ────────────────────────────────────────────────
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRejectDialog, setShowRejectDialog] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [showSignatureDialog, setShowSignatureDialog] = useState(false);
  const [showTextDialog, setShowTextDialog] = useState(false);
  const [showDateDialog, setShowDateDialog] = useState(false);
  const [showConsentDialog, setShowConsentDialog] = useState(false);
  const [showDropdownDialog, setShowDropdownDialog] = useState(false);
  const [showPauseDialog, setShowPauseDialog] = useState(false);
  const [currentField, setCurrentField] = useState<SignerField | null>(null);
  const [signatures, setSignatures] = useState<SignatureData[]>([]);

  const [textInput, setTextInput] = useState('');
  const [dateInput, setDateInput] = useState('');
  const [dropdownValue, setDropdownValue] = useState('');

  const [consentAccepted, setConsentAccepted] = useState(false);

  // Adopted signature/initials for THIS session — used to auto-fill all
  // remaining signature fields the moment the signer adopts in any one of
  // them. Held in state (not just a ref) so adopting also re-saves to the
  // server-side profile for next time.
  const [adoptedSignature, setAdoptedSignature] = useState<string | null>(
    sessionData.saved_signature ?? null,
  );
  const [adoptedInitials, setAdoptedInitials] = useState<string | null>(
    sessionData.saved_initials ?? null,
  );

  // ── Auto-fill auto_date fields on mount ───────────────────────────────
  useEffect(() => {
    const autoDateFields = sessionData.fields.filter(
      (f) => f.type === 'auto_date' && f.signer_id === sessionData.signer_id,
    );
    if (autoDateFields.length === 0) return;

    // Today in South Africa, as the server will stamp it on submit (the
    // server's date wins; this is the preview). It used the device's own
    // clock and time zone, with the time appended.
    const now = sastIsoDate();

    setSignatures((prev) => {
      const newEntries = autoDateFields
        .filter((f) => !prev.some((s) => s.field_id === f.id))
        .map((f) => ({ field_id: f.id, type: 'auto_date' as const, value: now }));
      return newEntries.length > 0 ? [...prev, ...newEntries] : prev;
    });
  }, [sessionData]);

  // Restores paused work on mount and saves it on every change.
  useInProgressSignatures({ token, signatures, phase, setSignatures, setPhase });

  // P3.5 — hidden file input wired up to the active attachment field.
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  // Files still on their way. The document cannot be sent before they arrive:
  // sending ends the link, and the file would be refused without a word.
  const [uploads, setUploads] = useState(0);
  const isUploading = uploads > 0;
  const [_attachments, setAttachments] = useState<
    Record<string, { id: string; filename: string; size: number }>
  >({});

  const {
    pageDims,
    renderedPages,
    pdfLoading,
    pdfError,
    retryPdf,
    setCanvasRef,
    setPlaceholderRef,
  } = useSigningPdf(sessionData.document_url, zoom);
  const { docRef, zoomMin, zoomMax, handleZoomIn, handleZoomOut } = usePageZoom(
    zoom,
    setZoom,
    pageDims,
  );

  const { envelope_title, fields = [] } = sessionData;
  const isFieldsLocked = sessionData.is_turn === false;

  const usesZeroBasedIndexing = useMemo(() => fields.some((f) => f.page === 0), [fields]);

  const displayPageCount = useMemo(() => {
    const pdfPageCount = sessionData.page_count || 1;
    const maxFieldPage =
      fields.length > 0
        ? Math.max(...fields.map((f) => f.page)) + (usesZeroBasedIndexing ? 1 : 0)
        : 1;
    return Math.max(pdfPageCount, maxFieldPage);
  }, [sessionData.page_count, fields, usesZeroBasedIndexing]);

  const signerFields = useMemo(
    () => fields.filter((f) => f.signer_id === sessionData.signer_id),
    [fields, sessionData.signer_id],
  );

  // P4.5 / P4.6 — Build a `valuesMap` of every field's current answer
  // (signer-entered first, prefill fallback) and feed the rule engine.
  // Conditional fields use this to evaluate visibility; calculated
  // fields use it to compute their derived display value.
  const valuesMap = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const f of signerFields) {
      const sig = signatures.find((s) => s.field_id === f.id);
      const raw = sig?.value ?? f.value ?? '';
      if (raw != null) map[f.id] = String(raw);
    }
    return map;
  }, [signerFields, signatures]);

  const ruleState = useMemo(
    () => evaluateRuleState(signerFields, valuesMap),
    [signerFields, valuesMap],
  );

  // "Clear when hidden" in the studio: the answer goes when its field does, so
  // the field is empty if it comes back. (Without it the answer comes back.)
  // A detail of the sender's that the signer had corrected is emptied: taken
  // out, the correction would give way to the detail it had replaced.
  useEffect(() => {
    const kept = pruneHiddenValues(signerFields, valuesMap, ruleState);
    if (kept === valuesMap) return;
    const theirs = new Set(signerFields.filter((f) => f.value).map((f) => f.id));
    setSignatures((prev) => {
      const isKept = (s: SignatureData) => s.field_id in kept || !(s.field_id in valuesMap);
      if (prev.every(isKept)) return prev;
      return prev
        .filter((s) => isKept(s) || theirs.has(s.field_id))
        .map((s) => (isKept(s) ? s : { ...s, value: '' }));
    });
  }, [signerFields, valuesMap, ruleState]);

  // Visible fields drive everything user-facing — render, gating,
  // navigation. Hidden fields stay in `signerFields` so the rule
  // engine can still resolve cross-references in their formulas if
  // they ever become visible later.
  const visibleSignerFields = useMemo(
    () => signerFields.filter((f) => ruleState[f.id]?.visible !== false),
    [signerFields, ruleState],
  );

  // P4.5 — Required gate respects the engine's effective-required flag
  // so a hidden conditional field never blocks completion. P4.6 —
  // Calculated fields are display-only; we exclude them from the
  // required gate (their value is auto-derived).
  const requiredFields = useMemo(
    () =>
      visibleSignerFields
        .filter((f) => {
          // Notes are read-only sender text — never part of the required gate.
          if (f.type === 'note') return false;
          const meta = (f.metadata ?? {}) as { calculated?: { formula?: string } };
          if (meta.calculated?.formula) return false;
          return ruleState[f.id]?.requiredEffective ?? f.required;
        })
        // Reading order: by page, then by row (a field within 0.6% of the
        // page's height is on the same row), then left to right.
        .sort((a, b) => a.page - b.page || (Math.abs(a.y - b.y) < 0.6 ? a.x - b.x : a.y - b.y)),
    [visibleSignerFields, ruleState],
  );

  // P3.6 — A field is "complete" if the signer entered something OR the
  // server pre-filled it with a non-empty value. Locked prefills always
  // count as complete; unlocked prefills count until the signer touches
  // them (in which case `signatures` takes over). This unblocks the
  // submit button when every required field has SOME value source.
  const isFieldFilledByPrefillOrSig = useCallback(
    (field: SignerField) => {
      const sig = signatures.find((s) => s.field_id === field.id);
      // Any value the field arrived with counts: a prefill, or a default the
      // sender typed. Only prefills counted, so a field showing the sender's
      // default still blocked "Finish". (Sending now keeps those values.)
      return (sig?.value ?? field.value ?? '').trim() !== '';
    },
    [signatures],
  );

  const completedFields = useMemo(
    () => requiredFields.filter((f) => isFieldFilledByPrefillOrSig(f)),
    [requiredFields, isFieldFilledByPrefillOrSig],
  );

  const progress =
    requiredFields.length > 0 ? (completedFields.length / requiredFields.length) * 100 : 100;

  const allRequiredFieldsCompleted = completedFields.length === requiredFields.length;

  // The field in hand, the one open for typing, and Start / Next field.
  const inPlace = useCallback((f: SignerField) => typeInPlace && typesInPlace(f), [typeInPlace]);
  const steps = useFieldSteps({
    steps: requiredFields,
    isDone: isFieldFilledByPrefillOrSig,
    open: (field) => handleFieldClick(field),
    inPlace,
    block: typeInPlace ? 'center' : 'start',
  });
  const { openFieldId, closeOpenField, makeOpenChange, advanceFrom, markActive, next } = steps;
  const { nextFrom, backFrom } = steps;

  // ==================== FIELD CLICK HANDLERS ====================

  const handleCheckboxToggle = useCallback((field: SignerField) => {
    setSignatures((prev) => {
      const existing = prev.find((s) => s.field_id === field.id);
      if (existing) {
        if (existing.value === 'true') {
          return prev.filter((s) => s.field_id !== field.id);
        }
        return prev.map((s) => (s.field_id === field.id ? { ...s, value: 'true' } : s));
      }
      return [...prev, { field_id: field.id, type: 'checkbox', value: 'true' }];
    });
  }, []);

  const handleFieldClick = useCallback(
    (field: SignerField) => {
      // Reading mode — fields are inert. The bottom-bar CTA is the only way in.
      if (phase === 'reading') return;

      // P3.6 — Prefill: a locked, server-resolved field is read-only. We
      // surface a tooltip elsewhere; here we just no-op the click so the
      // dialog never opens. Unlocked prefills DO open the dialog (so the
      // signer can edit) and pre-populate the input from `field.value`.
      if (isLockedValue(field)) return;

      // A field typed in place closes (keeping what was typed) when another
      // field is tapped, dialog or not: one field in hand at a time.
      closeOpenField();
      markActive(field.id);
      setCurrentField(field);
      setError(null);

      switch (field.type) {
        case 'signature':
        case 'initials':
          setShowSignatureDialog(true);
          break;
        case 'text': {
          const existingText =
            signatures.find((s) => s.field_id === field.id)?.value ?? field.value ?? '';
          setTextInput(existingText);
          setShowTextDialog(true);
          break;
        }
        case 'date': {
          const existingDate =
            signatures.find((s) => s.field_id === field.id)?.value ?? field.value ?? '';
          setDateInput(isoDateOf(existingDate));
          setShowDateDialog(true);
          break;
        }
        case 'checkbox':
          handleCheckboxToggle(field);
          break;
        case 'auto_date': {
          const now = sastIsoDate();
          setSignatures((prev) => {
            const existing = prev.find((s) => s.field_id === field.id);
            if (existing)
              return prev.map((s) => (s.field_id === field.id ? { ...s, value: now } : s));
            return [...prev, { field_id: field.id, type: 'auto_date', value: now }];
          });
          break;
        }
        // Radio shares the option-picker dialog (same metadata.options).
        case 'radio':
        case 'dropdown': {
          const existingDropdown = signatures.find((s) => s.field_id === field.id)?.value || '';
          setDropdownValue(existingDropdown);
          setShowDropdownDialog(true);
          break;
        }
        // P3.5 — open the OS file picker for attachment fields. The actual
        // upload is triggered by the hidden <input type="file">'s onChange
        // handler so we get the File reference without an extra dialog.
        case 'attachment': {
          setCurrentField(field);
          attachmentInputRef.current?.click();
          break;
        }
      }
    },
    [phase, signatures, handleCheckboxToggle, closeOpenField, markActive],
  );

  /**
   * When a signer adopts a signature/initials in any field, we:
   *   1. Record it for THIS field.
   *   2. Auto-apply the same value to all OTHER empty fields of the same
   *      type owned by this signer.
   *   3. Remember the adopted value in component state so subsequent fields
   *      adopted via the dialog default to it.
   *   4. Best-effort persist to the server-side profile so the next
   *      envelope sent to this email opens with it pre-loaded.
   */
  const handleSignatureSave = useCallback(
    (signatureData: string) => {
      if (!currentField) return;

      const fieldType = currentField.type as 'signature' | 'initials';
      const sameTypeFields = signerFields.filter((f) => f.type === fieldType);

      setSignatures((prev) => {
        const next = [...prev];
        sameTypeFields.forEach((f) => {
          const idx = next.findIndex((s) => s.field_id === f.id);
          if (f.id === currentField.id) {
            // Always apply to the field the signer explicitly tapped.
            if (idx >= 0) next[idx] = { ...next[idx]!, value: signatureData };
            else next.push({ field_id: f.id, type: fieldType, value: signatureData });
          } else if (idx < 0) {
            // Auto-apply to OTHER empty same-type fields owned by this signer.
            // Already-filled fields are NOT overwritten — the signer may have
            // intentionally given them different values.
            next.push({ field_id: f.id, type: fieldType, value: signatureData });
          }
        });
        return next;
      });

      if (fieldType === 'signature') setAdoptedSignature(signatureData);
      else setAdoptedInitials(signatureData);

      // Persist to server-side profile in the background — never block.
      void esignSignerService.saveSignerSignature(token, {
        [fieldType === 'signature' ? 'signature' : 'initials']: signatureData,
      } as { signature?: string; initials?: string });

      setShowSignatureDialog(false);
      setCurrentField(null);
      advanceFrom(currentField.id);
    },
    [currentField, signerFields, token, advanceFrom],
  );

  /** Keeps the typed text when it passes the field's checks; false if it did not. */
  const saveText = useCallback(() => {
    if (!currentField || !textInput.trim()) return false;
    const checked = checkFieldText(currentField, textInput);
    if (!checked.ok) {
      setError(checked.message);
      return false;
    }
    const value = checked.value;
    setSignatures((prev) => {
      const existing = prev.find((s) => s.field_id === currentField.id);
      if (existing) {
        return prev.map((s) => (s.field_id === currentField.id ? { ...s, value } : s));
      }
      return [...prev, { field_id: currentField.id, type: 'text', value }];
    });

    setShowTextDialog(false);
    setCurrentField(null);
    setTextInput('');
    setError(null);
    return true;
  }, [currentField, textInput]);

  const handleTextSave = useCallback(() => {
    if (currentField && saveText()) advanceFrom(currentField.id);
  }, [currentField, saveText, advanceFrom]);

  const saveDate = useCallback(() => {
    if (!currentField || !dateInput) return false;

    // Midnight where the signer is. The bare date is midnight in Greenwich,
    // which to a signer in the Americas is still the day before.
    const formatted = new Date(`${dateInput}T00:00:00`).toLocaleDateString('en-ZA', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    setSignatures((prev) => {
      const existing = prev.find((s) => s.field_id === currentField.id);
      if (existing) {
        return prev.map((s) => (s.field_id === currentField.id ? { ...s, value: formatted } : s));
      }
      return [...prev, { field_id: currentField.id, type: 'date', value: formatted }];
    });

    setShowDateDialog(false);
    setCurrentField(null);
    setDateInput('');
    return true;
  }, [currentField, dateInput]);

  const handleDateSave = useCallback(() => {
    if (currentField && saveDate()) advanceFrom(currentField.id);
  }, [currentField, saveDate, advanceFrom]);

  // ── The phone's field sheet ──
  /** Closes the sheet without keeping what was typed (its X, or Escape). */
  const handleSheetClose = useCallback(() => {
    setShowTextDialog(false);
    setShowDateDialog(false);
    setCurrentField(null);
    setTextInput('');
    setDateInput('');
    setError(null);
  }, []);

  /**
   * The sheet's Next and Back keep what was typed (when it passes its checks)
   * and move: Next to the next empty required field, Back to the required
   * field before this one. With nothing typed the field is left as it was
   * ("Skip for now").
   */
  const moveFromSheet = useCallback(
    (move: (fieldId: string) => void) => {
      if (!currentField) return;
      const typed = currentField.type === 'date' ? dateInput : textInput.trim();
      if (!typed) handleSheetClose();
      else if (!(currentField.type === 'date' ? saveDate() : saveText())) return;
      move(currentField.id);
    },
    [currentField, dateInput, textInput, handleSheetClose, saveDate, saveText],
  );
  const handleSheetNext = useCallback(() => moveFromSheet(nextFrom), [moveFromSheet, nextFrom]);
  const handleSheetBack = useCallback(() => moveFromSheet(backFrom), [moveFromSheet, backFrom]);

  const handleDropdownSave = useCallback(() => {
    if (!currentField || !dropdownValue) return;

    setSignatures((prev) => {
      const existing = prev.find((s) => s.field_id === currentField.id);
      if (existing) {
        return prev.map((s) =>
          s.field_id === currentField.id ? { ...s, value: dropdownValue } : s,
        );
      }
      // Record the field's real type ('dropdown' or 'radio').
      const type = currentField.type === 'radio' ? ('radio' as const) : ('dropdown' as const);
      return [...prev, { field_id: currentField.id, type, value: dropdownValue }];
    });

    setShowDropdownDialog(false);
    setCurrentField(null);
    setDropdownValue('');
    advanceFrom(currentField.id);
  }, [currentField, dropdownValue, advanceFrom]);

  // ==================== PRIMARY CTA ====================

  /** The single bottom-bar CTA: Start, then Next field, then Finish (the
   *  consent). Its label, behaviour and styling follow the phase and what is
   *  left to fill. */
  const handlePrimaryCta = useCallback(() => {
    if (isFieldsLocked || isUploading) return;
    if (phase === 'reading') setPhase('signing');
    if (phase === 'reading' || !allRequiredFieldsCompleted) {
      next();
      return;
    }
    setShowConsentDialog(true);
  }, [phase, isFieldsLocked, isUploading, allRequiredFieldsCompleted, next]);

  const primaryCtaLabel = useMemo(() => {
    if (isFieldsLocked) return 'Locked';
    if (isUploading) return 'Uploading';
    if (phase === 'reading') return 'Start';
    return allRequiredFieldsCompleted ? 'Finish' : 'Next field';
  }, [phase, allRequiredFieldsCompleted, isFieldsLocked, isUploading]);

  const primaryCtaTone = useMemo(() => {
    if (isFieldsLocked) return 'bg-gray-400 hover:bg-gray-400 cursor-not-allowed';
    if (phase === 'reading') return 'bg-indigo-600 hover:bg-indigo-700';
    if (!allRequiredFieldsCompleted) return 'bg-amber-500 hover:bg-amber-600 text-white';
    return 'bg-green-600 hover:bg-green-700';
  }, [phase, allRequiredFieldsCompleted, isFieldsLocked]);

  // ==================== SUBMIT ====================

  const handleFinalSubmit = useCallback(async () => {
    if (!consentAccepted) return;

    setShowConsentDialog(false);
    setIsSubmitting(true);
    setError(null);

    try {
      // P4.6 — Stamp computed values for calculated fields onto the
      // submission payload so the server-rendered PDF/certificate sees
      // the same numbers the signer saw on screen. Skip if the field
      // is hidden or the formula failed to evaluate.
      // Only what is on the page is sent. An answer typed before its field was
      // hidden, or a signature applied to a block that was never shown, was
      // sent as well, and was printed on the signed document.
      const augmented: SignatureData[] = signatures.filter(
        (s) => ruleState[s.field_id]?.visible !== false,
      );
      for (const f of signerFields) {
        const calcDisplay = ruleState[f.id]?.calculatedValue;
        if (!calcDisplay) continue;
        if (ruleState[f.id]?.visible === false) continue;
        const idx = augmented.findIndex((s) => s.field_id === f.id);
        if (idx >= 0) {
          augmented[idx] = { ...augmented[idx]!, value: calcDisplay, type: 'text' };
        } else {
          augmented.push({ field_id: f.id, type: 'text', value: calcDisplay });
        }
      }
      const result = await submitSignature(token, augmented);
      if (result.success) {
        forgetProgress(token);
        onComplete();
      } else {
        setError(result.error || 'Failed to submit signature. Please try again.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }, [consentAccepted, token, signatures, signerFields, ruleState, submitSignature, onComplete]);

  const handleRejectSubmit = useCallback(async () => {
    if (!rejectReason.trim()) return;
    setShowRejectDialog(false);
    const failure = await onReject(rejectReason);
    if (failure) setError(failure);
    else forgetProgress(token);
  }, [rejectReason, onReject, token]);

  // ==================== PAUSE / SAVE & FINISH LATER ====================

  const handlePauseConfirm = useCallback(async () => {
    setShowPauseDialog(false);
    // Best-effort audit. localStorage already has the in-progress state so
    // the signer can return and continue.
    try {
      await esignSignerService.pauseSigning(token, {
        completed: completedFields.length,
        required: requiredFields.length,
      });
    } catch {
      /* non-critical */
    }
    // Send the user away. The browser tab close is the cleanest UX; a
    // navigation here would feel arbitrary so we just let them close.
    // Try to close the tab; modern browsers will only close tabs the
    // script opened, so as a fallback navigate home.
    window.close();
    setTimeout(() => {
      if (!window.closed) window.location.href = homeAddress();
    }, 250);
  }, [token, completedFields.length, requiredFields.length]);

  // ==================== DOWNLOAD ORIGINAL FOR READ ====================

  const handleDownloadOriginal = useCallback(() => {
    if (!sessionData.document_url) return;
    // Opening in a new tab gives the signer a Download / Print option via
    // the browser's built-in PDF viewer on every platform.
    window.open(sessionData.document_url, '_blank', 'noopener,noreferrer');
  }, [sessionData.document_url]);

  const isReading = phase === 'reading';

  /** One page's fields, earlier signers' entries and size at the current zoom. */
  const pageView = (pageNumber: number) => {
    // P4.5 — Render only fields the rule engine considers
    // visible. Hidden conditional fields disappear from the
    // page entirely so the signer never wonders what they are.
    const pageFields = visibleSignerFields.filter((f) =>
      usesZeroBasedIndexing ? f.page === pageNumber - 1 : f.page === pageNumber,
    );
    const priorEntries = (sessionData.completed_fields ?? []).filter((f) =>
      usesZeroBasedIndexing ? f.page === pageNumber - 1 : f.page === pageNumber,
    );

    const dim = pageDims.find((d) => d.pageNumber === pageNumber);
    // The page box is the PDF page at the zoom, exactly: its drawing fills it
    // and its fields are placed as percentages of it (usePageZoom).
    const scale = zoom / 100;
    const pageW = dim ? dim.width * scale : undefined;
    const pageH = dim ? dim.height * scale : undefined;
    return { pageFields, priorEntries, dim, scale, pageW, pageH };
  };

  /** What one of the signer's fields shows: its value, fill state and lock. */
  const fieldView = (field: SignerField) => {
    const signature = signatures.find((s) => s.field_id === field.id);
    // P3.6 — When a field has a server-resolved prefill
    // value AND the signer hasn't entered anything yet,
    // show the prefill as the field's display value. A
    // locked prefill *always* wins (signer can't override).
    // P4.6 — Calculated fields are read-only and their
    // value is the engine-computed display string. They
    // override prefill / signer input.
    const meta = (field.metadata ?? {}) as { calculated?: { formula?: string } };
    const prefillLocked = isLockedValue(field);
    const calculatedDisplay = ruleState[field.id]?.calculatedValue ?? null;
    const isCalculated = !!meta.calculated?.formula;
    const effectiveSignatureValue =
      calculatedDisplay ?? signature?.value ?? (field.value ? field.value : undefined);
    const isFilledEffective = !!effectiveSignatureValue;
    const isNext = steps.guideFieldId === field.id;
    return {
      signature,
      prefillLocked,
      calculatedDisplay,
      isCalculated,
      effectiveSignatureValue,
      isFilledEffective,
      isNext,
      isOpen: openFieldId === field.id,
    };
  };

  /**
   * P2.5 1.9 — accept inline commits for plain text & date fields. SA-ID and
   * other masked formats still go through the modal (handled inside
   * FieldHighlight via metadata.format).
   */
  const makeInlineCommit = (field: SignerField) => (fieldId: string, value: string) => {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      // Empty string clears the field.
      setSignatures((prev) => prev.filter((s) => s.field_id !== fieldId));
      return true;
    }
    setSignatures((prev) => {
      const existing = prev.find((s) => s.field_id === fieldId);
      const sigType = field.type === 'date' ? 'date' : 'text';
      if (existing) {
        return prev.map((s) =>
          s.field_id === fieldId ? { ...s, value: trimmed, type: sigType } : s,
        );
      }
      return [...prev, { field_id: fieldId, type: sigType, value: trimmed }];
    });
    return true;
  };

  /** P3.5 — the hidden attachment input's change handler. */
  const handleAttachmentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset so the same file can be re-selected after a failure.
    e.target.value = '';
    if (!file || !currentField) return;
    if (file.size > 25 * 1024 * 1024) {
      setError('Attachment exceeds the 25MB limit.');
      return;
    }
    const fieldId = currentField.id;
    setUploads((n) => n + 1);
    try {
      const result = await uploadAttachmentForSigner(token, fieldId, file);
      setAttachments((prev) => ({
        ...prev,
        [fieldId]: { id: result.attachmentId, filename: result.filename, size: result.size },
      }));
      setSignatures((prev) => {
        const next = prev.filter((s) => s.field_id !== fieldId);
        next.push({
          field_id: fieldId,
          type: 'attachment',
          value: `attachment:${result.attachmentId}`,
        });
        return next;
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to upload attachment.';
      setError(message);
      await onCheckLapsed?.(message);
    } finally {
      setUploads((n) => n - 1);
    }
  };

  return {
    phase,
    zoom,
    zoomMin,
    zoomMax,
    docRef,
    isSubmitting,
    isUploading,
    error,
    setError,
    showRejectDialog,
    setShowRejectDialog,
    rejectReason,
    setRejectReason,
    showSignatureDialog,
    setShowSignatureDialog,
    showTextDialog,
    setShowTextDialog,
    showDateDialog,
    setShowDateDialog,
    showConsentDialog,
    setShowConsentDialog,
    showDropdownDialog,
    setShowDropdownDialog,
    showPauseDialog,
    setShowPauseDialog,
    currentField,
    setCurrentField,
    signatures,
    textInput,
    setTextInput,
    dateInput,
    setDateInput,
    dropdownValue,
    setDropdownValue,
    consentAccepted,
    setConsentAccepted,
    adoptedSignature,
    adoptedInitials,
    attachmentInputRef,
    renderedPages,
    pdfLoading,
    pdfError,
    retryPdf,
    setCanvasRef,
    setPlaceholderRef,
    sessionData,
    envelope_title,
    isFieldsLocked,
    displayPageCount,
    requiredFields,
    completedFields,
    progress,
    allRequiredFieldsCompleted,
    handleFieldClick,
    handleSignatureSave,
    handleTextSave,
    handleDateSave,
    handleDropdownSave,
    handlePrimaryCta,
    primaryCtaLabel,
    primaryCtaTone,
    handleFinalSubmit,
    handleRejectSubmit,
    handlePauseConfirm,
    handleZoomIn,
    handleZoomOut,
    handleDownloadOriginal,
    isReading,
    pageView,
    fieldView,
    makeInlineCommit,
    makeOpenChange,
    advanceFrom,
    previousStep: currentField ? steps.previousOf(currentField.id) : undefined,
    handleSheetNext,
    handleSheetBack,
    handleSheetClose,
    handleAttachmentChange,
  };
}
