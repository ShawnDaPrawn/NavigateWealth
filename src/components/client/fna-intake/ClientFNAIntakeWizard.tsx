/**
 * ClientFNAIntakeWizard — client-led Step 1 intake per FNA domain
 */

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { BrandSectionLoader } from '../../ui/brand-loader';
import { Button } from '../../ui/button';
import { FNAIntakeConsentDialog } from './FNAIntakeConsentDialog';
import { InvestmentIntakeStep1 } from './InvestmentIntakeStep1';
import { EstateIntakeStep1 } from './EstateIntakeStep1';
import { IntakeReadOnlyReview } from './IntakeReadOnlyReview';
import { RetirementIllustrativeProjection } from './RetirementIllustrativeProjection';
import {
  getIntakeDraft,
  saveIntakeDraft,
  submitIntakeSession,
  type FnaIntakeDomain,
  type FnaIntakeSession,
} from '../../../services/fna-intake-api';
import { fnaKeys } from '../../../utils/queryKeys';
import type {
  RetirementFNAInputs,
  RetirementFNAAdjustments,
} from '../../admin/modules/retirement-fna';
import type { MedicalFNAInputs } from '../../admin/modules/medical-fna';
import type { InformationGatheringInput } from '../../admin/modules/risk-planning-fna';
import type { TaxPlanningInputs } from '../../admin/modules/tax-planning-fna';
import { Step1InputForm as LazyRetirementStep1 } from '../../admin/modules/retirement-fna';
import { Step1InputForm as LazyMedicalStep1 } from '../../admin/modules/medical-fna';
import { Step1InformationGathering as LazyRiskStep1 } from '../../admin/modules/risk-planning-fna';
import { Step1InputForm as LazyTaxStep1 } from '../../admin/modules/tax-planning-fna';

/** How often answers are kept while the client goes on typing. The server
 * takes 60 saves an hour from one person. */
const KEEP_EVERY_MS = 90_000;

type Answers = Record<string, unknown>;

/** The retirement form holds its assumptions beside the answers; both are kept. */
const retirementAnswers = (data: RetirementFNAInputs, assumptions: RetirementFNAAdjustments) => ({
  ...data,
  assumptions,
});

interface ClientFNAIntakeWizardProps {
  clientId: string;
  domain: FnaIntakeDomain;
  readOnly?: boolean;
  onComplete?: () => void;
  onCancel?: () => void;
}

export function ClientFNAIntakeWizard({
  clientId,
  domain,
  readOnly: readOnlyProp = false,
  onComplete,
  onCancel,
}: ClientFNAIntakeWizardProps) {
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [session, setSession] = useState<FnaIntakeSession | null>(null);
  const [pendingInputs, setPendingInputs] = useState<Answers>({});
  // What the form opens with. It does not follow later saves: a form that is
  // handed its answers again puts them over what was typed during the save.
  const [openedWith, setOpenedWith] = useState<Answers>({});
  const [showConsent, setShowConsent] = useState(false);
  const [showProjection, setShowProjection] = useState(false);

  const isReadOnly = readOnlyProp || session?.status === 'submitted';
  const hasSavedInputs = Object.keys(openedWith).length > 0;

  // Reads the open form as it stands (each form registers itself), and what
  // of it the server already has.
  const readForm = useRef<(() => Answers) | null>(null);
  const savedText = useRef<string | null>(null);
  const trackDraft = useCallback((read: () => unknown) => {
    readForm.current = read as () => Answers;
    savedText.current ??= JSON.stringify(read());
  }, []);

  // One save at a time, so an older one cannot land after a newer one.
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());
  const save = useCallback(
    (inputs: Answers) => {
      const asTyped = JSON.stringify(readForm.current?.() ?? inputs);
      const before = savedText.current;
      savedText.current = asTyped;
      const saving = lastSave.current.then(() => saveIntakeDraft(clientId, domain, inputs));
      lastSave.current = saving.catch(() => {
        if (savedText.current === asTyped) savedText.current = before;
      });
      return saving;
    },
    [clientId, domain],
  );

  /** The answers in the form that the server does not have, or null. */
  const unsavedAnswers = useCallback((): Answers | null => {
    const inputs = readForm.current?.();
    return inputs && JSON.stringify(inputs) !== savedText.current ? inputs : null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadFailed(false);
      readForm.current = null;
      savedText.current = null;
      try {
        const draft = await getIntakeDraft(clientId, domain);
        if (!cancelled) {
          setSession(draft);
          setPendingInputs(draft?.inputs ?? {});
          setOpenedWith(draft?.inputs ?? {});
        }
      } catch {
        // An empty form here was saved over the answers it could not load.
        if (!cancelled) setLoadFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [clientId, domain, attempt]);

  const invalidateStatus = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: fnaKeys.batchStatus(clientId) });
  }, [clientId, queryClient]);

  // "Your progress is saved as you go": while the client types, when they turn
  // to another app, and when they go to another page. Quietly, and only when
  // something changed; a save that fails is tried again the next time.
  useEffect(() => {
    const keep = () => {
      const inputs = unsavedAnswers();
      if (inputs) save(inputs).then(invalidateStatus, () => undefined);
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') keep();
    };
    const timer = setInterval(keep, KEEP_EVERY_MS);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      keep();
    };
  }, [unsavedAnswers, save, invalidateStatus]);

  const persistDraft = useCallback(
    async (inputs: Record<string, unknown>) => {
      if (isReadOnly) return null;
      setIsSaving(true);
      try {
        const saved = await save(inputs);
        setSession(saved);
        setPendingInputs(inputs);
        invalidateStatus();
        toast.success('Progress saved');
        return saved;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Failed to save progress');
        return null;
      } finally {
        setIsSaving(false);
      }
    },
    [save, invalidateStatus, isReadOnly],
  );

  const handleContinueLater = useCallback(async () => {
    // A save that is still on its way can fail, and then this is the last
    // chance to keep what it held.
    setIsSaving(true);
    await lastSave.current;
    setIsSaving(false);
    const inputs = unsavedAnswers();
    if (inputs && !(await persistDraft(inputs))) return;
    onCancel?.();
  }, [unsavedAnswers, persistDraft, onCancel]);

  const handleContinue = useCallback(
    async (inputs: Record<string, unknown>) => {
      if (isReadOnly) return;
      const saved = await persistDraft(inputs);
      if (saved) {
        setPendingInputs(inputs);
        if (domain === 'retirement') {
          setShowProjection(true);
        }
        setShowConsent(true);
      }
    },
    [persistDraft, domain, isReadOnly],
  );

  const handleSubmit = useCallback(async () => {
    if (isReadOnly) return;
    let activeSession = session;
    if (!activeSession?.id) {
      const saved = await persistDraft(pendingInputs);
      if (!saved) return;
      activeSession = saved;
      setSession(saved);
    }

    const sessionId = activeSession.id;
    if (!sessionId) {
      toast.error('Save your progress before submitting');
      return;
    }

    setIsSaving(true);
    try {
      await submitIntakeSession(sessionId);
      invalidateStatus();
      setShowConsent(false);
      toast.success('Submitted to your adviser for review');
      onComplete?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to submit');
    } finally {
      setIsSaving(false);
    }
  }, [session, pendingInputs, persistDraft, invalidateStatus, onComplete, isReadOnly]);

  if (loading) {
    return <BrandSectionLoader title="Loading your discovery form" />;
  }

  if (loadFailed) {
    return (
      <div
        role="alert"
        className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between"
      >
        <span>We could not load your saved answers. Check your connection and try again.</span>
        <div className="flex shrink-0 gap-2">
          {onCancel && (
            <Button type="button" variant="outline" size="sm" onClick={onCancel}>
              Go back
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const retirementInitial = openedWith as Partial<RetirementFNAInputs>;
  const medicalInitial = openedWith as Partial<MedicalFNAInputs>;
  const riskInitial = openedWith as Partial<InformationGatheringInput>;
  const taxInitial = openedWith as Partial<TaxPlanningInputs>;

  return (
    <div className="space-y-4">
      {onCancel && !isReadOnly && (
        <div className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-gray-600">
            Your progress is saved as you go. You can leave and return anytime to finish.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleContinueLater()}
            disabled={isSaving}
            className="shrink-0"
          >
            Continue later
          </Button>
        </div>
      )}

      {session?.requestInfoAt && !isReadOnly && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your adviser needs more information. Please update your answers and submit again.
        </div>
      )}

      {isReadOnly && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {readOnlyProp || session?.status === 'submitted'
            ? 'Your submitted answers are shown below. You cannot edit until your adviser requests more information.'
            : 'Already submitted — your adviser is reviewing this intake.'}
        </div>
      )}

      {isReadOnly ? (
        <IntakeReadOnlyReview domain={domain} inputs={pendingInputs} />
      ) : (
        <>
          {domain === 'retirement' && showProjection && (
            <RetirementIllustrativeProjection
              inputs={pendingInputs as Partial<RetirementFNAInputs>}
            />
          )}

          <Suspense
            fallback={
              <div className="flex items-center justify-center py-12 text-gray-500">
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                Loading form…
              </div>
            }
          >
            {domain === 'retirement' && (
              <LazyRetirementStep1
                clientId={clientId}
                initialData={hasSavedInputs ? retirementInitial : {}}
                intakeMode
                hideAssumptionsTab
                submitLabel="Continue to submit"
                trackDraft={(read) => trackDraft(() => retirementAnswers(...read()))}
                onSaveDraft={(data, assumptions) =>
                  void persistDraft(retirementAnswers(data, assumptions))
                }
                onNext={(data: RetirementFNAInputs, assumptions: RetirementFNAAdjustments) =>
                  void handleContinue(retirementAnswers(data, assumptions))
                }
              />
            )}

            {domain === 'medical' && (
              <LazyMedicalStep1
                clientId={clientId}
                initialData={hasSavedInputs ? medicalInitial : undefined}
                intakeMode
                submitLabel="Continue to submit"
                trackDraft={trackDraft}
                onSaveDraft={(data: MedicalFNAInputs) =>
                  void persistDraft(data as unknown as Record<string, unknown>)
                }
                onNext={(data: MedicalFNAInputs) =>
                  void handleContinue(data as unknown as Record<string, unknown>)
                }
              />
            )}

            {domain === 'risk' && (
              <LazyRiskStep1
                clientId={clientId}
                initialData={hasSavedInputs ? riskInitial : undefined}
                intakeMode
                submitLabel="Continue to submit"
                trackDraft={trackDraft}
                onSaveDraft={(data: InformationGatheringInput) =>
                  void persistDraft(data as unknown as Record<string, unknown>)
                }
                onNext={(data: InformationGatheringInput) =>
                  void handleContinue(data as unknown as Record<string, unknown>)
                }
              />
            )}

            {domain === 'tax' && (
              <LazyTaxStep1
                clientId={clientId}
                initialData={hasSavedInputs ? taxInitial : {}}
                intakeMode
                submitLabel="Continue to submit"
                trackDraft={trackDraft}
                onSaveDraft={(data: TaxPlanningInputs) =>
                  void persistDraft(data as unknown as Record<string, unknown>)
                }
                onNext={(data: TaxPlanningInputs) =>
                  void handleContinue(data as unknown as Record<string, unknown>)
                }
              />
            )}

            {domain === 'investment' && (
              <InvestmentIntakeStep1
                initialInputs={openedWith}
                isSaving={isSaving}
                readOnly={false}
                trackDraft={trackDraft}
                onSaveDraft={(inputs) => void persistDraft(inputs)}
                onContinue={(inputs) => void handleContinue(inputs)}
              />
            )}

            {domain === 'estate' && (
              <EstateIntakeStep1
                initialInputs={openedWith}
                isSaving={isSaving}
                readOnly={false}
                trackDraft={trackDraft}
                onSaveDraft={(inputs) => void persistDraft(inputs)}
                onContinue={(inputs) => void handleContinue(inputs)}
              />
            )}
          </Suspense>
        </>
      )}

      <FNAIntakeConsentDialog
        open={showConsent && !isReadOnly}
        onOpenChange={setShowConsent}
        onConfirm={() => void handleSubmit()}
        isSubmitting={isSaving}
      />
    </div>
  );
}
