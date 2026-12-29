import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '../../../../ui/button';
import { Badge } from '../../../../ui/badge';

import { RoAStepStart } from './roa-steps/RoAStepStart';
import { RoAStepClient } from './roa-steps/RoAStepClient';
import { RoAStepModules } from './roa-steps/RoAStepModules';
import { RoAStepModuleConversation } from './roa-steps/RoAStepModuleConversation';
import { RoAStepReview } from './roa-steps/RoAStepReview';
import { Check, Save } from 'lucide-react';
import { useUnfinishedWork } from '../../../../shared/unsaved-changes';
import { useNarrativeEdits } from './roa-steps/useNarrativeEdits';
import { RoADraft, RoAModule, RoAField, RoAEvidenceItem } from '../types';
import type { RoAModuleConversationStatus } from '../types';
import { roaApi } from '../api';
import { adviceEngineKeys } from '../hooks/queryKeys';
import {
  getFallbackRuntimeModules,
  getModuleRuntimeStatus,
  moduleContractToRuntimeModule,
} from '../roaModuleRuntime';
import { ErrorState, useBreadcrumbTrail, useConfirm } from '../../../layout/page';

export type { RoADraft, RoAModule, RoAField, RoAEvidenceItem };

/**
 * What changes on the open draft, or how to work that out from the newest one. A
 * whole draft, with its id, is the server's newest copy of it.
 */
export type RoADraftUpdate = Partial<RoADraft> | ((current: RoADraft) => Partial<RoADraft>);

/**
 * Conversation is the default authoring mode; only modules explicitly set to
 * 'form' use the legacy form details flow.
 */
function isConversationModule(module: RoAModule | undefined): boolean {
  return (module?.authoringMode ?? 'conversation') !== 'form';
}

const STEPS = [
  { id: 'start', title: 'Start', description: 'Begin RoA draft' },
  { id: 'client', title: 'Client', description: 'Select or create client' },
  { id: 'modules', title: 'Modules', description: 'Choose advice modules' },
  {
    id: 'details',
    title: 'Module details',
    description: 'Complete each module with the AI assistant',
  },
  { id: 'review', title: 'Review & compile', description: 'Compile and export' },
];

/** What this wizard edits. The rest of a draft is written by the server. */
const EDITED_HERE = [
  'clientId',
  'clientData',
  'selectedModules',
  'moduleData',
  'moduleOutputs',
] as const;

/** The client step's "existing or new client" stands in the address: no way out. */
const OWN_PARAMS = ['roaClient'] as const;

/** The saved draft, with what the adviser changed while the save was on its way. */
function withLaterEdits(saved: RoADraft, sent: RoADraft, current: RoADraft): RoADraft {
  const later = EDITED_HERE.filter((field) => current[field] !== sent[field]);
  return { ...saved, ...Object.fromEntries(later.map((field) => [field, current[field]])) };
}

export function DraftRoAInterface() {
  const { confirm: askConfirm, confirmDialog } = useConfirm();
  const [currentStep, setCurrentStep] = useState(0);
  // The top-bar trail follows the wizard: "Draft RoA / Client", "/ Modules"…
  // (Advice Engine sets "Draft RoA" when the tab opens; this component is only
  // mounted on that tab, so it owns the trail from here.)
  useBreadcrumbTrail(
    currentStep === 0
      ? [{ label: 'Draft RoA' }]
      : [
          { label: 'Draft RoA', onClick: () => setCurrentStep(0) },
          { label: STEPS[currentStep].title },
        ],
  );
  const [roaDraft, setRoaDraft] = useState<RoADraft | null>(null);
  // The draft as the server last had it: the answers on it are for that client.
  const savedDraft = useRef<RoADraft | null>(null);
  const openDraft = (draft: RoADraft) => {
    savedDraft.current = draft;
    setRoaDraft(draft);
    narratives.forget();
  };
  /**
   * The draft as the server has it now. Its copy does not hold what was changed
   * here since `sent`, so that stays.
   */
  const takeStored = (stored: RoADraft, sent = savedDraft.current ?? stored) => {
    savedDraft.current = stored;
    setRoaDraft((current) =>
      current?.id === stored.id ? withLaterEdits(stored, sent, current) : current,
    );
  };
  const updateDraft = (updates: RoADraftUpdate) => {
    if (typeof updates !== 'function' && updates.id) {
      takeStored(updates as RoADraft);
      return;
    }
    setRoaDraft((prev) =>
      prev ? { ...prev, ...(typeof updates === 'function' ? updates(prev) : updates) } : null,
    );
  };

  const narratives = useNarrativeEdits(roaDraft, updateDraft);
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [discardingDraftId, setDiscardingDraftId] = useState<string | null>(null);
  // Synchronous re-entry guard so a double-click on "Begin RoA Draft" can't fire
  // two concurrent creates (each POST would spawn a separate empty draft).
  const creatingDraftRef = useRef(false);
  const queryClient = useQueryClient();
  const {
    data: activeContracts = [],
    error: contractsError,
    refetch: refetchContracts,
  } = useQuery({
    queryKey: adviceEngineKeys.roa.moduleContracts({ status: 'active' }),
    queryFn: () => roaApi.getModuleContracts({ status: 'active' }),
    staleTime: 5 * 60 * 1000,
  });
  const {
    data: allDrafts = [],
    isLoading: isLoadingDrafts,
    error: draftsError,
    refetch: refetchDrafts,
  } = useQuery({
    queryKey: adviceEngineKeys.roa.drafts(),
    queryFn: () => roaApi.listDrafts(),
    staleTime: 30 * 1000,
  });
  const existingDrafts = allDrafts.filter((draft) => !draft.lockedAt);
  const finalisedDrafts = allDrafts.filter((draft) => Boolean(draft.lockedAt));
  const contractModules = activeContracts.map(moduleContractToRuntimeModule);
  const availableModules =
    contractModules.length > 0 ? contractModules : getFallbackRuntimeModules();

  // Track which drafts have already had their conversation started so we only
  // POST /conversation/start once per draft when entering the conversation step.
  const startedConversationFor = useRef<Set<string>>(new Set());

  useEffect(() => {
    const draftId = roaDraft?.id;
    // Starting writes to the row the save is writing, so it waits its turn.
    if (currentStep !== 3 || !draftId || isAutoSaving) return;
    if (startedConversationFor.current.has(draftId)) return;
    // Only relevant when at least one selected module uses conversation mode.
    const hasConversationModule = roaDraft.selectedModules.some((moduleId) =>
      isConversationModule(availableModules.find((module) => module.id === moduleId)),
    );
    if (!hasConversationModule) return;

    startedConversationFor.current.add(draftId);
    roaApi
      .startConversation(draftId)
      .then(({ progress: convProgress }) => {
        const statusMap: Record<string, RoAModuleConversationStatus> = {};
        convProgress.modules.forEach((module) => {
          statusMap[module.moduleId] = module.status;
        });
        updateDraft({ moduleConversationStatus: statusMap });
        queryClient.invalidateQueries({ queryKey: adviceEngineKeys.roa.draft(draftId) });
      })
      .catch((error) => {
        startedConversationFor.current.delete(draftId);
        console.error('Failed to start RoA conversation:', error);
        toast.error(
          error instanceof Error ? error.message : 'Could not start the module conversation.',
        );
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStep, roaDraft?.id, isAutoSaving]);

  const handleNext = async () => {
    if (currentStep >= STEPS.length - 1) return;
    if (currentStep === 1 && saved && changesClient) {
      await changeClient(saved);
      return;
    }
    setCurrentStep(currentStep + 1);
    await autoSave();
  };

  /**
   * The server clears a draft's answers when its client changes. So ask first,
   * and move on with its reply: the copy here still holds the old answers.
   */
  const changeClient = async (saved: RoADraft) => {
    if (saved.selectedModules.length > 0) {
      const ok = await askConfirm({
        title: 'Change the client on this draft?',
        description: `The answers, conversations, uploads and documents captured for ${
          saved.clientSnapshot?.displayName || 'the previous client'
        } will be removed. The modules you chose stay.`,
        confirmLabel: 'Change client',
        destructive: true,
      });
      if (!ok) return;
    }
    if (!(await autoSave())) return;
    queryClient.removeQueries({ queryKey: adviceEngineKeys.roa.draft(saved.id) });
    startedConversationFor.current.delete(saved.id);
    setCurrentStep(2);
  };

  const handlePrevious = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const autoSave = async (sent = roaDraft): Promise<boolean> => {
    if (!sent) return false;

    setIsAutoSaving(true);
    try {
      const saved = await narratives.inTurn(() => roaApi.saveDraft(sent.id, sent));
      takeStored(saved, sent);
      queryClient.invalidateQueries({ queryKey: adviceEngineKeys.roa.drafts() });
      return true;
    } catch (error) {
      console.error('Failed to save RoA draft:', error);
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not save RoA draft — your changes are kept locally.',
      );
      setRoaDraft((prev) =>
        prev
          ? {
              ...prev,
              updatedAt: new Date(),
            }
          : null,
      );
      return false;
    } finally {
      setIsAutoSaving(false);
    }
  };

  const saved = savedDraft.current;
  const changedHere =
    !!roaDraft && !!saved && EDITED_HERE.some((field) => roaDraft[field] !== saved[field]);
  // The server clears a draft's answers when its client changes: "Continue" asks first.
  const changesClient = !!saved?.clientId && saved.clientId !== roaDraft?.clientId;
  const { leave, leaveDialog } = useUnfinishedWork({
    unfinished: changedHere || narratives.unsaved,
    message: 'What you changed in this Record of Advice is not saved yet.',
    onSave: changesClient
      ? undefined
      : async () => (await narratives.saveAll()) && (!changedHere || (await autoSave())),
    ownParams: OWN_PARAMS,
  });

  const createNewDraft = async () => {
    // Create the draft on the server up front (POST) so it owns a real id. The
    // wizard then updates this record via PUT on every step, and the
    // conversation endpoints (start/chat) require the draft to exist
    // server-side — without this first create, those calls fail with
    // "RoA draft not found".
    if (creatingDraftRef.current) return;
    creatingDraftRef.current = true;
    setIsAutoSaving(true);
    try {
      const created = await roaApi.saveDraft(null, {
        selectedModules: [],
        moduleData: {},
        status: 'draft',
        version: 1,
      });
      openDraft(created);
      setCurrentStep(1); // Move to client step
      queryClient.invalidateQueries({ queryKey: adviceEngineKeys.roa.drafts() });
    } catch (error) {
      console.error('Failed to create RoA draft:', error);
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not start a new RoA draft. Please try again.',
      );
    } finally {
      creatingDraftRef.current = false;
      setIsAutoSaving(false);
    }
  };

  /** Goes on at the first step that is not filled in. */
  const goOnWith = (draft: RoADraft) => {
    if (!draft.clientId && !draft.clientData) {
      setCurrentStep(1); // Client step
    } else if (draft.selectedModules.length === 0) {
      setCurrentStep(2); // Modules step
    } else {
      setCurrentStep(3); // Details step
    }
  };

  const resumeExistingDraft = (listed: RoADraft) => {
    // The draft in hand goes on as it stands: the list's copy can be older.
    if (roaDraft?.id === listed.id) {
      goOnWith(roaDraft);
      return;
    }
    leave(() => {
      openDraft(listed);
      goOnWith(listed);
    });
  };

  const discardDraft = async (draft: RoADraft) => {
    const label = draft.clientData
      ? `${draft.clientData.firstName} ${draft.clientData.lastName}`.trim()
      : draft.clientSnapshot?.displayName || draft.id;
    const ok = await askConfirm({
      title: `Discard this RoA draft${label ? ` for ${label}` : ''}?`,
      description:
        'Uploaded evidence and generated drafts for this draft will be removed from the file index.',
      confirmLabel: 'Discard draft',
      destructive: true,
    });
    if (!ok) return;

    setDiscardingDraftId(draft.id);
    try {
      await roaApi.deleteDraft(draft.id);
      queryClient.invalidateQueries({ queryKey: adviceEngineKeys.roa.drafts() });
      queryClient.removeQueries({ queryKey: adviceEngineKeys.roa.draft(draft.id) });
      toast.success('Draft discarded');
      if (roaDraft?.id === draft.id) {
        setRoaDraft(null);
        setCurrentStep(0);
      }
    } catch (error) {
      console.error('Failed to discard RoA draft:', error);
      toast.error(error instanceof Error ? error.message : 'Could not discard draft');
    } finally {
      setDiscardingDraftId(null);
    }
  };

  const resumeFinalisedDraft = (draft: RoADraft) =>
    leave(() => {
      openDraft(draft);
      setCurrentStep(4); // Locked finals are reviewed on the compile/export step only
    });

  const canProceed = () => {
    switch (currentStep) {
      case 0: // Start
        return true;
      case 1: // Client
        return roaDraft && (roaDraft.clientId || roaDraft.clientData);
      case 2: // Modules
        return roaDraft && roaDraft.selectedModules.length > 0;
      case 3: // Conversation (form fallback per module)
        return (
          roaDraft &&
          roaDraft.selectedModules.every((moduleId) => {
            const module = availableModules.find((item) => item.id === moduleId);
            if (isConversationModule(module)) {
              // Conversation modules are complete when the backend marks them so.
              return roaDraft.moduleConversationStatus?.[moduleId] === 'complete';
            }
            // Legacy form modules still use the runtime form status.
            const moduleData = roaDraft.moduleData[moduleId];
            if (!module || !moduleData) return false;
            return getModuleRuntimeStatus(
              module,
              moduleData,
              roaDraft.moduleEvidence?.[moduleId] || {},
            ).complete;
          })
        );
      case 4: // Review
        return true;
      default:
        return false;
    }
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 0:
        return (
          <RoAStepStart
            onCreateNew={() => leave(() => void createNewDraft())}
            onResume={resumeExistingDraft}
            onResumeFinal={resumeFinalisedDraft}
            onDiscardDraft={discardDraft}
            discardingDraftId={discardingDraftId}
            existingDrafts={existingDrafts}
            finalisedDrafts={finalisedDrafts}
            isLoadingDrafts={isLoadingDrafts}
            draftsError={draftsError as Error | null}
            onRetryDrafts={() => void refetchDrafts()}
            isCreating={isAutoSaving}
          />
        );
      case 1:
        return <RoAStepClient draft={roaDraft} onUpdate={updateDraft} />;
      case 2:
        // A failed contracts load is an error, not the built-in fallback list.
        if (contractsError) {
          return (
            <ErrorState
              title="Unable to load advice modules"
              onRetry={() => void refetchContracts()}
              details={(contractsError as Error).message}
            />
          );
        }
        return (
          <RoAStepModules draft={roaDraft} onUpdate={updateDraft} modules={availableModules} />
        );
      case 3:
        return (
          <RoAStepModuleConversation
            draft={roaDraft}
            onUpdate={updateDraft}
            modules={availableModules}
            onAllComplete={() => {
              if (canProceed()) handleNext();
            }}
          />
        );
      case 4:
        return (
          <RoAStepReview
            draft={roaDraft}
            narratives={narratives}
            onUpdate={updateDraft}
            onDraftReplaced={(nextDraft) => {
              openDraft(nextDraft);
              queryClient.invalidateQueries({ queryKey: adviceEngineKeys.roa.drafts() });
            }}
            modules={availableModules}
          />
        );
      default:
        return null;
    }
  };

  const WIZARD_STEPS = STEPS.slice(1);
  const continueLabel =
    currentStep === 1
      ? 'Continue to modules'
      : currentStep === 3
        ? 'Continue to review'
        : 'Continue';

  if (currentStep === 0) {
    return (
      <div className="space-y-6">
        {renderStepContent()}
        {confirmDialog}
        {leaveDialog}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Step progress */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ol aria-label="Record of Advice steps" className="flex flex-wrap items-center gap-2">
          {WIZARD_STEPS.map((step, offset) => {
            const index = offset + 1;
            const done = index < currentStep;
            const current = index === currentStep;
            return (
              <li key={step.id} className="flex items-center gap-2">
                <span
                  aria-current={current ? 'step' : undefined}
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                    done
                      ? 'bg-nw-violet text-white'
                      : current
                        ? 'border-2 border-nw-violet text-nw-violet'
                        : 'bg-gray-100 text-nw-text-3'
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : index}
                </span>
                <span
                  className={`text-sm ${current ? 'font-semibold text-nw-ink' : 'text-nw-text-2'}`}
                >
                  {step.title}
                </span>
                {offset < WIZARD_STEPS.length - 1 && (
                  <span aria-hidden="true" className="mx-1 h-px w-6 bg-nw-line" />
                )}
              </li>
            );
          })}
        </ol>
        <div className="flex items-center gap-2">
          {isAutoSaving && (
            <Badge variant="outline" className="border-blue-200 text-blue-600">
              <Save className="mr-1 h-3 w-3" aria-hidden="true" />
              Saving...
            </Badge>
          )}
          {roaDraft && <Badge variant="secondary">Draft v{roaDraft.version}</Badge>}
        </div>
      </div>

      {/* Step Content */}
      <div className="rounded-xl border border-nw-line bg-white p-6">{renderStepContent()}</div>

      {/* Navigation */}
      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={handlePrevious}>
          Back
        </Button>
        {currentStep < STEPS.length - 1 && (
          <Button onClick={handleNext} disabled={!canProceed() || isAutoSaving}>
            {continueLabel}
          </Button>
        )}
      </div>
      {confirmDialog}
      {leaveDialog}
    </div>
  );
}
