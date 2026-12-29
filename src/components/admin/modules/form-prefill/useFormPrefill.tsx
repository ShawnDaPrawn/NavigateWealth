/**
 * Hook for unified form prefill with review-before-apply flow.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { FormPrefillId, PrefillResolveResponse } from '../../../../shared/form-prefill/types';
import { getFormFieldMappings } from '../../../../shared/form-prefill/form-field-registry';
import { logPrefillAudit, resolveFormPrefill } from '../../../../services/form-prefill-api';
import { clientKeysApi } from '../client-keys';
import { PrefillReviewModal } from './PrefillReviewModal';
import { PrefillBanner } from './PrefillBanner';
import { missingFromProfile } from './prefillWords';

/**
 * Sets `a.b.c` on `target`, copying each nested object on the way down.
 * `target` is a shallow copy of the form's state, so writing into its nested
 * objects in place would mutate that state (Estate's `familyInfo.*` fields).
 */
function setNestedValue(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let cursor: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const child = cursor[key];
    cursor[key] =
      child && typeof child === 'object' ? { ...(child as Record<string, unknown>) } : {};
    cursor = cursor[key] as Record<string, unknown>;
  }
  cursor[parts[parts.length - 1]] = value;
}

/** Reads `a.b.c` from an object. */
function valueAt(source: Record<string, unknown>, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], source);
}

/** The fields the record can fill that still hold what a new form starts with. */
function unchangedFields(
  formId: FormPrefillId,
  values: Record<string, unknown>,
  startingValues: Record<string, unknown>,
): string[] {
  return getFormFieldMappings(formId)
    .map(({ formField }) => formField)
    .filter((field) => valueAt(values, field) === valueAt(startingValues, field));
}

function applyMatchesToValues(
  currentValues: Record<string, unknown>,
  matches: PrefillResolveResponse['matches'],
  selectedFields: string[],
  overwriteConflicts: boolean,
): Record<string, unknown> {
  const next = { ...currentValues };

  for (const match of matches) {
    if (!selectedFields.includes(match.formField)) continue;
    if (match.conflict && !overwriteConflicts) continue;

    if (match.formField.includes('.')) {
      setNestedValue(next, match.formField, match.proposedValue);
    } else {
      next[match.formField] = match.proposedValue;
    }
  }

  return next;
}

interface UseFormPrefillOptions {
  clientId?: string;
  formId: FormPrefillId;
  /**
   * What the form holds, or how to read it. A form that draws only the field
   * that is typed in hands over the reader: its own copy is older than that.
   */
  currentValues: Record<string, unknown> | (() => Record<string, unknown>);
  /**
   * What a new form holds before anybody has answered: R0, "No", "Single". A
   * field that has held nothing else is open, so the client's record fills it
   * instead of standing under "The form already has a different value". Leave it
   * out for a draft or an intake: there the same value can be an answer.
   */
  startingValues?: Record<string, unknown>;
  /** Asks for the client's record as soon as the form opens: a new analysis. */
  autoStart?: boolean;
  onApplyValues: (values: Record<string, unknown>) => void;
  autoOpenReview?: boolean;
  intakeInputs?: Record<string, unknown>;
}

export function useFormPrefill({
  clientId,
  formId,
  currentValues,
  startingValues,
  autoStart = false,
  onApplyValues,
  autoOpenReview = true,
  intakeInputs,
}: UseFormPrefillOptions) {
  const [loading, setLoading] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [result, setResult] = useState<PrefillResolveResponse | null>(null);
  const [appliedCount, setAppliedCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => () => setReviewOpen(false), []);

  const valuesNow = useCallback(
    () => (typeof currentValues === 'function' ? currentValues() : currentValues),
    [currentValues],
  );

  // A field that has held something else is answered, also when it holds its
  // starting value again: "2 children" from the record, corrected to none.
  const everChanged = useRef(new Set<string>());
  useEffect(() => {
    if (!startingValues) return;
    const unchanged = unchangedFields(formId, valuesNow(), startingValues);
    for (const { formField } of getFormFieldMappings(formId)) {
      if (!unchanged.includes(formField)) everChanged.current.add(formField);
    }
  });

  /** What somebody answered: without the fields that are still open. */
  const answeredValues = useCallback(() => {
    const answered = { ...valuesNow() };
    if (!startingValues) return answered;
    for (const field of unchangedFields(formId, answered, startingValues)) {
      if (!everChanged.current.has(field)) setNestedValue(answered, field, undefined);
    }
    return answered;
  }, [formId, startingValues, valuesNow]);

  const runResolve = useCallback(async () => {
    if (!clientId) return null;
    setLoading(true);
    try {
      const response = await resolveFormPrefill({
        clientId,
        formId,
        currentFormValues: answeredValues(),
        options: { intakeInputs, includePolicies: true, includeClientKeys: true },
      });
      setResult(response);
      return response;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load prefill matches');
      return null;
    } finally {
      setLoading(false);
    }
  }, [clientId, formId, answeredValues, intakeInputs]);

  const openReview = useCallback(async () => {
    const response = await runResolve();
    if (response && response.matches.length > 0) {
      setReviewOpen(true);
    } else if (response) {
      toast.info('No client data matches found for this form.');
    }
  }, [runResolve]);

  /**
   * Recalculates the client's keys from their saved policies, then opens the
   * review. This is the one way any FNA pulls fresh policy totals (existing
   * cover, medical aid, retirement capital) — through the same review as
   * everything else, never straight into the form.
   */
  const refreshFromPolicies = useCallback(async () => {
    if (!clientId) return;
    setRefreshing(true);
    try {
      await clientKeysApi.recalculateClientKeys(clientId);
      await openReview();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to refresh client keys from policies',
      );
    } finally {
      setRefreshing(false);
    }
  }, [clientId, openReview]);

  const startPrefill = useCallback(async () => {
    if (!clientId) return;
    const response = await runResolve();
    if (!response) return;

    if (autoOpenReview && response.matches.length > 0) {
      setReviewOpen(true);
      return;
    }

    if (response.matches.length === 0) return;

    const safeFields = response.matches.filter((m) => !m.conflict).map((m) => m.formField);
    const merged = applyMatchesToValues(valuesNow(), response.matches, safeFields, false);
    onApplyValues(merged);
    setAppliedCount(safeFields.length);
    await logPrefillAudit({
      clientId,
      formId,
      appliedFields: safeFields,
      resolverVersion: response.resolverVersion,
    }).catch(() => undefined);
  }, [autoOpenReview, clientId, formId, onApplyValues, runResolve, valuesNow]);

  // A ref: the form draws itself again before a state set here would count, and
  // the record would be asked for twice.
  const started = useRef(false);
  useEffect(() => {
    if (!autoStart || !clientId || started.current) return;
    started.current = true;
    void startPrefill();
  }, [autoStart, clientId, startPrefill]);

  const handleApply = async (selectedFields: string[], overwriteConflicts: boolean) => {
    if (!result || !clientId) return;
    const merged = applyMatchesToValues(
      valuesNow(),
      result.matches,
      selectedFields,
      overwriteConflicts,
    );
    onApplyValues(merged);
    setAppliedCount(selectedFields.length);
    setReviewOpen(false);
    toast.success(
      `Applied ${selectedFields.length} field${selectedFields.length === 1 ? '' : 's'} from client record`,
    );
    await logPrefillAudit({
      clientId,
      formId,
      appliedFields: selectedFields,
      resolverVersion: result.resolverVersion,
    }).catch(() => undefined);
  };

  const missingProfileHints = useMemo(
    () => (result && result.matches.length === 0 ? missingFromProfile(result) : []),
    [result],
  );

  const PrefillUI = (
    <>
      <PrefillBanner
        loading={loading || refreshing}
        compared={result !== null}
        matchCount={result?.matches.length ?? 0}
        appliedCount={appliedCount}
        resolverVersion={result?.resolverVersion}
        clientId={clientId}
        missingProfileHints={missingProfileHints}
        onReview={openReview}
        onReapply={startPrefill}
        onRefreshFromPolicies={clientId ? refreshFromPolicies : undefined}
      />
      <PrefillReviewModal
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        loading={loading}
        result={result}
        clientId={clientId}
        onRefresh={runResolve}
        onApply={handleApply}
        onSkip={() => setReviewOpen(false)}
      />
    </>
  );

  return {
    loading,
    result,
    reviewOpen,
    setReviewOpen,
    runResolve,
    openReview,
    startPrefill,
    refreshFromPolicies,
    refreshing,
    PrefillUI,
  };
}
