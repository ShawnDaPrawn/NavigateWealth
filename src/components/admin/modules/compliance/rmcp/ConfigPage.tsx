/**
 * RMCP → Configuration: the programme, the business risk assessment, the
 * questions and ratings for each account type, and the versions.
 *
 * What is on screen is the draft when there is one, otherwise the live
 * version. Changes stay in a working copy until "Save draft", and a draft
 * applies to new reports only once a person who may approve makes it live.
 */
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { useUnfinishedWork } from '../../../../shared/unsaved-changes';
import { DsButton, DsPill, DsSegmented, Notice, useConfirm } from '../../../layout/page';
import {
  SUBJECT_KINDS,
  SUBJECT_KIND_LABELS,
  validateRmcpConfig,
  type SubjectKind,
} from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import { useComplianceMutation, useRmcpVersion } from '../hooks';
import type { CompliancePages } from '../pages';
import { LoadFailed, LoadingRows, SectionRail, StickyFooter } from '../parts';
import { usePeople } from '../subjects';
import { BusinessRiskSection } from './config/BusinessRiskSection';
import { FactorsSection } from './config/FactorsSection';
import { OverridesSection } from './config/OverridesSection';
import { ProgrammeSection, type ProgrammeTarget } from './config/ProgrammeSection';
import { RatingsSection } from './config/RatingsSection';
import { ReportingSection } from './config/ReportingSection';
import { RequirementsSection } from './config/RequirementsSection';
import { RolesSection } from './config/RolesSection';
import { TestSection } from './config/TestSection';
import { ApproveDialog, VersionStrip } from './config/VersionStrip';
import { DownloadProgrammeButton } from './config/DownloadProgrammeButton';
import { VersionsSection } from './config/VersionsSection';
import { useRmcpDraft } from './config/useRmcpDraft';

const SECTIONS = [
  { id: 'programme', label: 'The programme' },
  { id: 'bra', label: 'Business risk assessment' },
  { id: 'factors', label: 'Questions and scoring' },
  { id: 'ratings', label: 'Ratings and due diligence' },
  { id: 'overrides', label: 'Override rules' },
  { id: 'test', label: 'Test a profile' },
  { id: 'reporting', label: 'Reporting and records' },
  { id: 'roles', label: 'Roles and training' },
  { id: 'versions', label: 'Versions and approval' },
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];
/** Moving between the sections keeps the working copy. */
const OWN_VIEWS = ['csec'];
const PER_KIND: readonly SectionId[] = ['factors', 'ratings', 'overrides', 'test'];

const KIND_SHORT: Record<SubjectKind, string> = {
  individual: 'Individual',
  staff: 'Staff',
  company: 'Company',
  trust: 'Trust',
};

/**
 * The open section, in `?csec=`. Written straight to the address rather than
 * through `useUrlState`, which asks about unsaved changes: moving between
 * sections keeps the working copy, so there is nothing to ask about.
 */
function useSection(): [SectionId, (next: SectionId) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get('csec');
  const value = SECTIONS.find((s) => s.id === raw)?.id ?? 'programme';
  const set = useCallback(
    (next: SectionId) =>
      setParams(
        (current) => {
          const p = new URLSearchParams(current);
          if (next === 'programme') p.delete('csec');
          else p.set('csec', next);
          return p;
        },
        { replace: true },
      ),
    [setParams],
  );
  return [value, set];
}

export function ConfigPage({ pages }: { pages: CompliancePages }) {
  const draft = useRmcpDraft();
  const { people } = usePeople();
  const [section, setSection] = useSection();
  const [kind, setKind] = useState<SubjectKind>('individual');
  const [oldVersion, setOldVersion] = useState<string | null>(null);
  const old = useRmcpVersion(oldVersion);
  const [approving, setApproving] = useState(false);
  const [approveError, setApproveError] = useState('');
  const { confirm, confirmDialog } = useConfirm();

  const save = useComplianceMutation(complianceApi.saveDraft);
  const discard = useComplianceMutation(() => complianceApi.discardDraft());
  const approve = useComplianceMutation(complianceApi.approveDraft);

  const { config, live, saved, dirty, editing, access } = draft;
  const reset = draft.reset;

  const saveNow = useCallback(async () => {
    if (!config) return false;
    try {
      const result = await save.mutateAsync(config);
      reset();
      toast.success(`Draft version ${result.version} saved`);
      return true;
    } catch (error) {
      toast.error(errorText(error));
      return false;
    }
  }, [config, save, reset]);

  const { leave, leaveDialog } = useUnfinishedWork({
    unfinished: dirty,
    onSave: saveNow,
    onDiscard: reset,
    message: 'You have unsaved changes to the RMCP configuration.',
    ownParams: OWN_VIEWS,
  });

  if (draft.isLoading) return <LoadingRows rows={8} label="Loading the configuration" />;
  if (!config) {
    return <LoadFailed what="The configuration" onRetry={() => void draft.refetch()} />;
  }

  const isDraft = editing || saved !== null;
  const problems = isDraft ? validateRmcpConfig(config) : [];
  const viewingOld = oldVersion !== null;
  const shown = viewingOld ? (old.data ?? null) : config;
  const readOnly = viewingOld || !draft.editable;

  const discardChanges = async () => {
    const ok = await confirm({
      title: 'Discard your changes?',
      description: saved
        ? `The configuration goes back to draft version ${saved.version} as it was last saved.`
        : live
          ? `The configuration goes back to live version ${live.version}.`
          : 'The configuration goes back to how it was last saved.',
      confirmLabel: 'Discard changes',
      destructive: true,
    });
    if (ok) reset();
  };

  const discardDraft = async () => {
    if (!saved || !live) return;
    const ok = await confirm({
      title: `Delete draft version ${saved.version}?`,
      description: `The changes in this draft are lost. Version ${live.version} stays live.`,
      confirmLabel: 'Delete draft',
      destructive: true,
    });
    if (!ok) return;
    discard.mutate(undefined, {
      onSuccess: () => {
        reset();
        toast.success('Draft deleted');
      },
      onError: (error) => toast.error(errorText(error)),
    });
  };

  const jump = (target: ProgrammeTarget) => {
    if ('section' in target) setSection(target.section);
    else leave(() => pages.openRmcp(target.view));
  };

  const canApproveNow = saved !== null && !dirty && problems.length === 0;
  const stripActions = viewingOld ? null : (
    <>
      {access.canEdit && live && !saved && !editing && (
        <DsButton onClick={draft.startEditing}>Edit</DsButton>
      )}
      {editing && !dirty && !saved && <DsButton onClick={reset}>Stop editing</DsButton>}
      {access.canEdit && saved && live && (
        <DsButton variant="danger" disabled={discard.isPending} onClick={() => void discardDraft()}>
          Discard draft
        </DsButton>
      )}
      {saved && access.canApprove && (
        <DsButton
          variant="primary"
          disabled={!canApproveNow}
          title={
            dirty
              ? 'Save your changes first'
              : problems.length
                ? 'Fix the problems listed first'
                : undefined
          }
          onClick={() => {
            setApproveError('');
            setApproving(true);
          }}
        >
          Approve and make live
        </DsButton>
      )}
    </>
  );

  const fw = shown?.frameworks[kind];
  const sectionProps = shown ? { config: shown, edit: draft.edit, readOnly } : null;

  return (
    <div className="grid gap-5">
      {viewingOld ? (
        <Notice
          title={`You are looking at version ${oldVersion} as it was approved.`}
          action={
            <span className="flex flex-wrap items-center gap-2">
              {shown && (
                <DownloadProgrammeButton config={shown} versions={draft.versions} size="sm" />
              )}
              <DsButton size="sm" onClick={() => setOldVersion(null)}>
                Back to the current version
              </DsButton>
            </span>
          }
        >
          It cannot be changed.
        </Notice>
      ) : (
        <>
          <VersionStrip
            config={config}
            live={live}
            isDraft={isDraft}
            dirty={dirty}
            problems={problems}
            versions={draft.versions}
            actions={stripActions}
          />
          {isDraft && saved && !access.canApprove && (
            <Notice title="This draft is waiting for approval.">
              Only a person who may approve in Compliance can make it live.
            </Notice>
          )}
          {!access.canEdit && (
            <Notice title="You can read the configuration but not change it.">
              Ask an administrator for permission to edit Compliance.
            </Notice>
          )}
        </>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <SectionRail
          label="Configuration sections"
          sections={SECTIONS.map((s) => ({
            id: s.id,
            label: s.label,
            badge:
              s.id === 'versions' && isDraft && !viewingOld ? (
                <DsPill tone="info">Draft</DsPill>
              ) : undefined,
          }))}
          value={section}
          onChange={setSection}
        />

        <div className="grid min-w-0 gap-5">
          {viewingOld && old.isLoading && <LoadingRows rows={6} label="Loading the version" />}
          {viewingOld && !old.isLoading && !shown && (
            <LoadFailed what={`Version ${oldVersion}`} onRetry={() => void old.refetch()} />
          )}

          {shown && sectionProps && fw && (
            <>
              {PER_KIND.includes(section) && (
                <div className="grid gap-3">
                  <DsSegmented
                    label="Account type"
                    value={kind}
                    onChange={setKind}
                    className="max-w-full self-start overflow-x-auto"
                    options={SUBJECT_KINDS.map((k) => ({
                      value: k,
                      label:
                        shown.frameworks[k].status === 'live'
                          ? KIND_SHORT[k]
                          : `${KIND_SHORT[k]} (draft)`,
                    }))}
                  />
                  {fw.status === 'live' ? (
                    <p className="flex flex-wrap items-center gap-2 text-sm text-nw-text-2">
                      <DsPill tone="ok">In use</DsPill>
                      <span className="min-w-0 flex-1 basis-56">
                        Reports for {SUBJECT_KIND_LABELS[kind].toLowerCase()} are scored with these
                        settings.
                      </span>
                      {!readOnly && (
                        <DsButton
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            draft.edit((c) => {
                              c.frameworks[kind].status = 'draft';
                            })
                          }
                        >
                          Switch back to draft
                        </DsButton>
                      )}
                    </p>
                  ) : (
                    <Notice
                      title={`${SUBJECT_KIND_LABELS[kind]}: this framework is a draft.`}
                      action={
                        readOnly ? undefined : (
                          <button
                            type="button"
                            className="text-sm font-semibold underline"
                            onClick={() =>
                              draft.edit((c) => {
                                c.frameworks[kind].status = 'live';
                              })
                            }
                          >
                            Switch to live
                          </button>
                        )
                      }
                    >
                      Reports cannot be started for {SUBJECT_KIND_LABELS[kind].toLowerCase()} while
                      it is a draft. Review the questions, ratings and requirements, switch it to
                      live, save, and have the key individual approve the new version.
                      {readOnly ? ' Choose Edit to change it.' : ''}
                    </Notice>
                  )}
                </div>
              )}

              {section === 'programme' && (
                <ProgrammeSection
                  config={shown}
                  live={viewingOld ? shown : live}
                  versions={draft.versions}
                  onJump={jump}
                />
              )}
              {section === 'bra' && <BusinessRiskSection {...sectionProps} />}
              {section === 'factors' && <FactorsSection key={kind} {...sectionProps} kind={kind} />}
              {section === 'ratings' && (
                <>
                  <RatingsSection {...sectionProps} kind={kind} />
                  <RequirementsSection {...sectionProps} kind={kind} />
                </>
              )}
              {section === 'overrides' && <OverridesSection {...sectionProps} kind={kind} />}
              {section === 'test' && <TestSection key={kind} config={shown} kind={kind} />}
              {section === 'reporting' && <ReportingSection {...sectionProps} />}
              {section === 'roles' && (
                <RolesSection
                  {...sectionProps}
                  staffNames={people.filter((p) => p.kind === 'staff').map((p) => p.name)}
                  onOpenRegister={(id) => leave(() => pages.openRegister(id))}
                />
              )}
              {section === 'versions' && (
                <VersionsSection
                  draft={!viewingOld && isDraft ? config : null}
                  live={live}
                  dirty={dirty}
                  problems={problems}
                  versions={draft.versions}
                  canApprove={access.canApprove && saved !== null}
                  canDiscard={access.canEdit && saved !== null && live !== null}
                  onApprove={() => {
                    setApproveError('');
                    setApproving(true);
                  }}
                  onDiscard={() => void discardDraft()}
                  onView={(version) => leave(() => setOldVersion(version))}
                />
              )}
            </>
          )}
        </div>
      </div>

      {dirty && !viewingOld && (
        <StickyFooter
          note={`Unsaved changes. Saving creates draft version ${config.version}, which must be approved before it applies to new reports.`}
        >
          <DsButton onClick={() => void discardChanges()} disabled={save.isPending}>
            Discard changes
          </DsButton>
          <DsButton variant="primary" onClick={() => void saveNow()} disabled={save.isPending}>
            {save.isPending ? 'Saving' : 'Save draft'}
          </DsButton>
        </StickyFooter>
      )}

      {approving && saved && (
        <ApproveDialog
          draft={saved}
          live={live}
          pending={approve.isPending}
          error={approveError}
          onClose={() => setApproving(false)}
          onApprove={(summary) =>
            approve.mutate(summary, {
              onSuccess: (result) => {
                setApproving(false);
                reset();
                toast.success(`Version ${result.version} is live`);
              },
              onError: (error) => setApproveError(errorText(error)),
            })
          }
        />
      )}
      {confirmDialog}
      {leaveDialog}
    </div>
  );
}
