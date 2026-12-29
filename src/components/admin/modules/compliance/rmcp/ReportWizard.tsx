/**
 * The five-step risk report wizard: a draft report, opened on the step it had
 * reached. Every change is saved to the draft as it is made; the rating so far
 * stays in view the whole way through.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { DsButton, DsMeta, DsSteps, Notice } from '../../../layout/page';
import {
  REPORT_STEPS,
  asksRelationship,
  beneficialOwners,
  checkSaIdNumber,
  currentRating,
  entityCheckOf,
  finaliseBlockers,
  identityAccounted,
  identityVerified,
  isEntityKind,
  isRaise,
  pepCategoryOf,
  relationshipOf,
  reportSteps,
  scoreAnswers,
  sentBack,
  type ComplianceEntity,
  type EntityCheck,
  type IdentityCheck,
  type RelationshipDetails,
  type RiskBand,
  type RiskReport,
  type RmcpConfig,
  type RmcpFramework,
} from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import { formatDate } from '../format';
import { useComplianceAccess, useReportMutation, useRmcp } from '../hooks';
import { usePageTitle } from '../pageTitle';
import type { CompliancePages } from '../pages';
import { BackLink, LoadFailed, LoadingRows, StickyFooter } from '../parts';
import { useSubjects } from '../entities';
import type { Person } from '../subjects';
import { KIND_LABELS, prefillOrigin } from './reportHelpers';
import { EntityStep } from './wizard/EntityStep';
import { IdentityStep } from './wizard/IdentityStep';
import { MediaStep } from './wizard/MediaStep';
import { QuestionsStep } from './wizard/QuestionsStep';
import { ReviewStep } from './wizard/ReviewStep';
import { SanctionsStop } from './wizard/SanctionsStop';
import { ScorePanel } from './wizard/ScorePanel';
import { ScreeningStep } from './wizard/ScreeningStep';
import type { StepProps } from './wizard/shared';
import { useDraftSaver, type SaveState } from './wizard/useDraftSaver';

const LAST_STEP = REPORT_STEPS.length - 1;
const clampStep = (step: number) => Math.max(0, Math.min(LAST_STEP, Math.round(step) || 0));

const SAVE_TEXT: Record<SaveState, string> = {
  idle: 'Changes are saved to the draft as you make them.',
  waiting: 'Saving…',
  saving: 'Saving…',
  saved: 'Saved to the draft.',
  failed: 'Not saved yet. Your changes are kept and will be sent again.',
};

export function ReportWizard({ report, pages }: { report: RiskReport; pages: CompliancePages }) {
  usePageTitle(report.number);
  const rmcp = useRmcp();
  const access = useComplianceAccess();
  const { byId, entityById, isLoading: subjectsLoading } = useSubjects();
  const forEntity = isEntityKind(report.subjectKind);

  // A company or trust report reads the entity record on every step: wait for it.
  if (rmcp.isLoading || (forEntity && subjectsLoading))
    return <LoadingRows rows={6} label="Loading the report" />;
  if (rmcp.isError || !rmcp.data) {
    return (
      <div className="grid gap-3">
        <BackLink onClick={pages.close}>Back to reports</BackLink>
        <LoadFailed
          what="The RMCP this report is scored with"
          onRetry={() => void rmcp.refetch()}
        />
      </div>
    );
  }

  const live = rmcp.data.live;
  if (!live) {
    return (
      <div className="grid gap-4">
        <BackLink onClick={pages.close}>Back to reports</BackLink>
        <Notice
          kind="attention"
          title="The RMCP has not been approved yet."
          action={
            <button
              type="button"
              className="text-sm font-semibold underline"
              onClick={() => pages.openRmcp('config')}
            >
              Open the configuration
            </button>
          }
        >
          {report.number} cannot be scored until a version is approved.
        </Notice>
      </div>
    );
  }

  if (report.status === 'stopped') {
    return (
      <div className="grid gap-5">
        <BackLink onClick={pages.close}>Back to reports</BackLink>
        <WizardHeading report={report} person={byId.get(report.subjectId) ?? null} live={live} />
        <SanctionsStop report={report} pages={pages} canApprove={access.canApprove} />
      </div>
    );
  }

  return (
    <WizardBody
      key={report.id}
      report={report}
      pages={pages}
      live={live}
      person={byId.get(report.subjectId) ?? null}
      entity={forEntity ? (entityById.get(report.subjectId) ?? null) : undefined}
    />
  );
}

function WizardHeading({
  report,
  person,
  live,
}: {
  report: RiskReport;
  person: Person | null;
  live: RmcpConfig;
}) {
  const role =
    report.subjectKind === 'staff'
      ? person?.roleLabel || KIND_LABELS.staff
      : KIND_LABELS[report.subjectKind];
  return (
    <header className="grid gap-1">
      <h1 className="text-2xl font-semibold text-nw-ink">{report.subjectName}</h1>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-nw-text-2">
        <span>{role}</span>
        <span aria-hidden="true">·</span>
        <span>
          Risk report <span className="font-mono text-nw-ink">{report.number}</span>
        </span>
        {report.reason && (
          <>
            <span aria-hidden="true">·</span>
            <span>{report.reason}</span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span>RMCP version {live.version}</span>
      </p>
    </header>
  );
}

function WizardBody({
  report,
  pages,
  live,
  person,
  entity,
}: {
  report: RiskReport;
  pages: CompliancePages;
  live: RmcpConfig;
  person: Person | null;
  /** The company or trust record: null when it is gone, undefined for a person's report. */
  entity?: ComplianceEntity | null;
}) {
  const access = useComplianceAccess();
  const steps = reportSteps(report.subjectKind);
  const readOnly = !access.canEdit;
  const framework: RmcpFramework = live.frameworks[report.subjectKind];
  const { queue, flush, state } = useDraftSaver(report.id);
  const finalise = useReportMutation((id: string) => complianceApi.finalise(id));
  const top = useRef<HTMLDivElement>(null);

  // What the person is editing. It starts from the saved draft and is the truth
  // on screen from then on: answers never jump back while a save is on its way.
  const [step, setStep] = useState(() => clampStep(report.step));
  const [answers, setAnswers] = useState(report.answers);
  // The first save stamps the draft with the live version: go on saying what it was.
  const [startedUnder] = useState(report.rmcpVersion);
  const [confirmedIds, setConfirmedIds] = useState<string[]>([]);
  // Worked out once from the draft as it was opened: it must not change as the
  // pre-filled answers are confirmed one by one.
  const [origin] = useState(() => prefillOrigin(report, framework));
  const [identity, setIdentity] = useState<IdentityCheck>(report.identity);
  const [relationship, setRelationship] = useState<RelationshipDetails>(() =>
    relationshipOf(report),
  );
  const [entityCheck, setEntityCheck] = useState<EntityCheck>(() => entityCheckOf(report));
  const [manualBand, setManualBand] = useState(report.manualBand);
  const [note, setNote] = useState(report.note);
  const [confirmed, setConfirmed] = useState(false);

  const working = useMemo<RiskReport>(() => {
    const idNumberValid =
      identity.idType === 'sa-id' && identity.idNumber
        ? checkSaIdNumber(identity.idNumber).valid
        : null;
    return {
      ...report,
      step,
      answers,
      prefilled: report.prefilled.filter((id) => !confirmedIds.includes(id)),
      identity: {
        ...identity,
        idNumberValid,
        // Who verified and when is stamped by the server.
        verifiedBy: report.identity.verifiedBy,
        verifiedAt: report.identity.verifiedAt,
      },
      relationship,
      ...(isEntityKind(report.subjectKind)
        ? {
            entity: {
              ...entityCheck,
              // Who confirmed and when is stamped by the server.
              confirmedBy: report.entity?.confirmedBy ?? '',
              confirmedAt: report.entity?.confirmedAt ?? '',
            },
          }
        : {}),
      manualBand,
      note,
    };
  }, [report, step, answers, confirmedIds, identity, relationship, entityCheck, manualBand, note]);

  const back = sentBack(report);
  const score = scoreAnswers(framework, working.answers);
  const rating = currentRating(working, framework, entity);
  const calculated = currentRating({ ...working, manualBand: '' }, framework, entity).band;
  const blockers = finaliseBlockers(working, framework, entity);
  const needsApproval =
    rating.band === 'high' || Boolean(pepCategoryOf(working, framework, entity));

  // A rating raised by hand that is no longer a raise (the answers caught up
  // with it, or passed it) falls away: a manual rating never lowers one here.
  useEffect(() => {
    if (readOnly || !manualBand || isRaise(calculated, manualBand)) return;
    setManualBand('');
    queue({ manualBand: '' }, true);
  }, [readOnly, manualBand, calculated, queue]);

  const goTo = useCallback(
    (next: number) => {
      const target = clampStep(next);
      setStep(target);
      if (!readOnly) queue({ step: target }, true);
      top.current?.scrollIntoView?.({ block: 'start' });
    },
    [queue, readOnly],
  );

  const leave = async (announce: boolean) => {
    if (!readOnly) {
      if (!(await flush())) return;
      if (announce) toast.success('Draft saved');
    }
    pages.close();
  };

  const submit = async () => {
    if (!(await flush())) return;
    finalise.mutate(report.id, {
      onSuccess: (next) =>
        toast.success(
          next.status === 'awaiting_approval'
            ? `${next.number} sent to the key individual for approval`
            : `${next.number} finalised. Next review ${formatDate(next.nextReviewOn)}`,
        ),
      onError: (e) => toast.error(errorText(e)),
    });
  };

  const stepProps: StepProps = {
    report: working,
    framework,
    person,
    entity,
    pages,
    access,
    readOnly,
    flush,
    goTo,
  };

  const hint = stepHint(
    step,
    working,
    score.questions - score.answered,
    blockers,
    confirmed,
    entity,
  );
  const canFinalise =
    !readOnly && access.canCreate && blockers.length === 0 && confirmed && !finalise.isPending;

  return (
    <div ref={top} className="grid gap-5">
      <BackLink onClick={() => void leave(false)}>Back to reports</BackLink>
      <WizardHeading report={report} person={person} live={live} />

      {readOnly && (
        <Notice title="You can read this draft but not change it.">
          Changing a risk report needs the edit permission for Compliance.
        </Notice>
      )}
      {back && (
        <Notice kind="attention" title={`Sent back by ${back.by} on ${formatDate(back.at)}.`}>
          {back.note}
        </Notice>
      )}
      {live.version !== startedUnder && (
        <Notice kind="attention" title={`RMCP version ${live.version} is live now.`}>
          This report was started under version {startedUnder}. It is scored, and will be finalised,
          under the live version. A question whose answers changed since then is asked again.
        </Notice>
      )}

      <DsSteps steps={steps} current={step} onStepClick={goTo} />
      <p className="-mt-2 text-[13px] text-nw-text-3 sm:hidden">
        Step {step + 1} of {steps.length} ·{' '}
        <span className="font-semibold text-nw-ink">{steps[step]}</span>
      </p>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <aside className="sticky top-0 z-10 order-first lg:static lg:order-last lg:self-stretch">
          <ScorePanel report={working} framework={framework} entity={entity} />
        </aside>

        <div className="grid min-w-0 gap-5">
          {step === 0 && (
            <QuestionsStep
              {...stepProps}
              origin={origin}
              declared={person?.declared}
              onAnswer={(questionId, index) => {
                setAnswers((current) => ({ ...current, [questionId]: index }));
                setConfirmedIds((ids) => (ids.includes(questionId) ? ids : [...ids, questionId]));
                queue({ answers: { [questionId]: index } });
              }}
            />
          )}
          {step === 1 && isEntityKind(report.subjectKind) && (
            <EntityStep
              {...stepProps}
              onChange={(patch, now) => {
                setEntityCheck((current) => ({ ...current, ...patch }));
                queue({ entity: patch }, now);
              }}
              onRelationship={(patch) => {
                setRelationship((current) => ({ ...current, ...patch }));
                queue({ relationship: patch });
              }}
            />
          )}
          {step === 1 && !isEntityKind(report.subjectKind) && (
            <IdentityStep
              {...stepProps}
              onChange={(patch, now) => {
                setIdentity((current) => ({ ...current, ...patch }));
                queue({ identity: patch }, now);
              }}
              onRelationship={(patch) => {
                setRelationship((current) => ({ ...current, ...patch }));
                queue({ relationship: patch });
              }}
            />
          )}
          {step === 2 && <ScreeningStep {...stepProps} />}
          {step === 3 && <MediaStep {...stepProps} />}
          {step === 4 && (
            <ReviewStep
              {...stepProps}
              settings={live.settings}
              blockers={blockers}
              confirmed={confirmed}
              onConfirmed={setConfirmed}
              onManualBand={(band: '' | RiskBand) => {
                setManualBand(band);
                queue({ manualBand: band }, true);
              }}
              onNote={(text) => {
                setNote(text);
                queue({ note: text });
              }}
            />
          )}

          <StickyFooter
            note={
              <span aria-live="polite">
                {hint ? <span className="text-nw-ink">{hint} </span> : null}
                {!readOnly && <DsMeta>{SAVE_TEXT[state]}</DsMeta>}
              </span>
            }
          >
            {step > 0 && <DsButton onClick={() => goTo(step - 1)}>Back</DsButton>}
            {!readOnly && <DsButton onClick={() => void leave(true)}>Save and close</DsButton>}
            {step < LAST_STEP ? (
              <DsButton variant="primary" onClick={() => goTo(step + 1)}>
                Next: {steps[step + 1]}
                <ArrowRight className="size-4" aria-hidden="true" />
              </DsButton>
            ) : (
              !readOnly && (
                <DsButton variant="primary" disabled={!canFinalise} onClick={() => void submit()}>
                  {finalise.isPending
                    ? 'Finalising'
                    : needsApproval
                      ? 'Send for approval'
                      : 'Finalise report'}
                </DsButton>
              )
            )}
          </StickyFooter>
        </div>
      </div>
    </div>
  );
}

/** What is still open on the step in view. A step can be left and come back to. */
function stepHint(
  step: number,
  report: RiskReport,
  unanswered: number,
  blockers: string[],
  confirmed: boolean,
  entity?: ComplianceEntity | null,
): string {
  switch (step) {
    case 0:
      return unanswered
        ? `${unanswered} ${unanswered === 1 ? 'question is' : 'questions are'} still to answer.`
        : '';
    case 1: {
      const relationship = relationshipOf(report);
      if (
        asksRelationship(report.subjectKind) &&
        !(relationship.purpose.trim() && relationship.sourceOfFunds.trim())
      ) {
        return 'The purpose of the relationship and the source of funds are still to record.';
      }
      if (isEntityKind(report.subjectKind)) {
        if (!entityCheckOf(report).confirmed) {
          return 'The details are not confirmed against the registration document yet.';
        }
        const owners = entity ? beneficialOwners(entity).owners : [];
        if (!owners.length) return 'No beneficial owner is identified yet.';
        return owners.some((o) => !identityAccounted(o.person))
          ? 'A beneficial owner’s identity is neither verified nor explained.'
          : '';
      }
      return identityVerified(report.identity) ? '' : 'Identity is not verified yet.';
    }
    case 2:
      if (!report.screening) return 'Screening has not been run yet.';
      return report.screening.hits.some((h) => h.decision === 'open')
        ? 'A possible match is waiting for your decision.'
        : '';
    case 3:
      if (report.adverseMedia.status === 'not_run') return 'Run the check, or record why not.';
      if (report.adverseMedia.status === 'unavailable') return 'The check could not run.';
      return report.adverseMedia.findings.some((f) => f.aiView !== 'not_adverse' && !f.decision)
        ? 'A result is waiting for your decision.'
        : '';
    default:
      if (blockers.length) {
        return `${blockers.length} ${blockers.length === 1 ? 'thing' : 'things'} to fix before this can be finalised.`;
      }
      return confirmed ? '' : 'Tick the confirmation to finish.';
  }
}
