/**
 * RMCP → Automation: when reviews fall due and what the system does about it.
 *
 * These settings are part of the RMCP, so they are saved as a draft and take
 * effect when the draft is approved under Configuration. Each setting says
 * whether the system acts on it today or only records it.
 */
import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { NumberInputField } from '../../../../ui/number-input';
import { DsButton, DsCard, Notice, useConfirm } from '../../../layout/page';
import {
  RISK_BANDS,
  RISK_BAND_LABELS,
  type RmcpAutomation,
} from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import { plural } from '../format';
import { useComplianceMutation } from '../hooks';
import type { CompliancePages } from '../pages';
import { Field, LoadFailed, LoadingRows, StickyFooter } from '../parts';
import { Automatic, ConfigCard, FormSection, NotAutomatic, SwitchRow } from './config/configParts';
import { wholeNumber } from './config/configHelpers';
import { useLeaveGuard } from './config/useLeaveGuard';
import { NightlyRunCard } from './lists/NightlyRun';
import { NIGHTLY_TIME } from './lists/nightly';
import { useRmcpDraft } from './config/useRmcpDraft';

type Trigger = keyof RmcpAutomation['triggers'];

const TRIGGERS: ReadonlyArray<{ key: Trigger; label: string }> = [
  { key: 'identity', label: 'Name, ID number or nationality' },
  { key: 'address', label: 'Home address or country of tax residence' },
  {
    key: 'declarations',
    label: 'Client declares they are politically exposed, or changes their source of funds',
  },
  { key: 'adviserFlag', label: 'An adviser flags unusual behaviour' },
];

export function AutomationPage({ pages }: { pages: CompliancePages }) {
  const draft = useRmcpDraft();
  const { config, live, saved, dirty, access, edit, reset } = draft;
  const [started, setStarted] = useState<number | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const save = useComplianceMutation(complianceApi.saveDraft);
  const startDue = useComplianceMutation(() => complianceApi.startDueReviews());

  const saveNow = useCallback(async () => {
    if (!config) return false;
    try {
      const result = await save.mutateAsync(config);
      reset();
      toast.success(`Saved to draft version ${result.version}. Approve it to make it apply.`);
      return true;
    } catch (error) {
      toast.error(errorText(error));
      return false;
    }
  }, [config, save, reset]);

  const guard = useLeaveGuard({
    id: 'compliance-rmcp-automation',
    dirty,
    onSave: saveNow,
    onDiscard: reset,
    message: 'You have unsaved changes to the automation settings.',
  });

  if (draft.isLoading) return <LoadingRows rows={8} label="Loading the automation settings" />;
  if (!config) {
    return <LoadFailed what="The automation settings" onRetry={() => void draft.refetch()} />;
  }

  const readOnly = !access.canEdit;
  const a = config.automation;
  const isDraft = dirty || saved !== null;
  const clients = config.frameworks.individual.bandRules;

  const setAutomation = <K extends keyof RmcpAutomation>(key: K, value: RmcpAutomation[K]) =>
    edit((c) => {
      c.automation[key] = value;
    });

  const openConfig = (section: string) => guard.tryAction(() => pages.openRmcp('config', section));

  const discardChanges = async () => {
    const ok = await confirm({
      title: 'Discard your changes?',
      description: 'The automation settings go back to how they were last saved.',
      confirmLabel: 'Discard changes',
      destructive: true,
    });
    if (ok) reset();
  };

  return (
    <div className="grid gap-5">
      <Notice
        kind={isDraft ? 'attention' : 'neutral'}
        title={
          !live
            ? 'The RMCP has not been approved yet, so none of this applies yet.'
            : isDraft
              ? `You are looking at draft version ${config.version}. Version ${live.version} is what runs until the draft is approved.`
              : `These are the settings of live version ${live.version}.`
        }
        action={
          <DsButton size="sm" onClick={() => openConfig('versions')}>
            {isDraft ? 'Open Configuration to approve' : 'Open Configuration'}
          </DsButton>
        }
      >
        Automation settings are part of the RMCP. A change is saved as a draft and takes effect when
        the draft is approved.
      </Notice>

      <NightlyRunCard canRun={access.canApprove} />

      <ConfigCard
        title="Start due reviews now"
        hint="Starts a draft review report for everyone whose rating expires within the lead time below and who has no report in progress."
        actions={
          access.canCreate && (
            <DsButton
              variant="primary"
              disabled={!live || startDue.isPending}
              onClick={() =>
                startDue.mutate(undefined, {
                  onSuccess: (result) => {
                    setStarted(result.created);
                    toast.success(
                      result.created
                        ? `${plural(result.created, 'review draft')} started`
                        : 'No reviews are due',
                    );
                  },
                  onError: (error) => toast.error(errorText(error)),
                })
              }
            >
              {startDue.isPending ? 'Checking' : 'Start due reviews now'}
            </DsButton>
          )
        }
      >
        <div className="ds-card-b grid gap-2 text-sm text-nw-text">
          {started !== null && (
            <p role="status" className="font-medium text-nw-ink">
              {started
                ? `${plural(started, 'review draft')} started. Find ${started === 1 ? 'it' : 'them'} under Reports.`
                : 'No reviews are due. Nothing was started.'}
            </p>
          )}
          <p>
            <b className="font-semibold text-nw-ink">What runs when.</b> Review drafts are started
            by the nightly job at {NIGHTLY_TIME}, when someone opens the RMCP tab in Compliance, and
            when someone presses this button.
          </p>
          <p>
            Lists are still uploaded by a person: they are not fetched from their publishers. After
            an upload the nightly job screens everyone against the new version, or a person can
            start it straight away from Screening lists.
          </p>
          {!live && <p className="text-nw-text-2">Reviews can start once the RMCP is approved.</p>}
        </div>
      </ConfigCard>

      <DsCard>
        <FormSection
          title="Regular reviews"
          hint="How long a rating stays valid before the person is assessed again."
        >
          <div>
            <p className="text-sm text-nw-text">
              Individual clients:{' '}
              {RISK_BANDS.map(
                (band) => `${RISK_BAND_LABELS[band]} every ${clients[band].reviewMonths} months`,
              ).join(', ')}
              .
            </p>
            <DsButton
              size="sm"
              variant="ghost"
              className="mt-1"
              onClick={() => openConfig('ratings')}
            >
              Change review intervals in Configuration
            </DsButton>
          </div>
          <Field
            label="Create the draft report this many days before it is due"
            hint="Between 0 and 180 days."
            htmlFor="draft-lead-days"
          >
            <NumberInputField
              id="draft-lead-days"
              className="max-w-[10rem]"
              value={a.draftLeadDays}
              disabled={readOnly}
              onValueChange={(v) => setAutomation('draftLeadDays', wholeNumber(v, 0, 180))}
            />
          </Field>
          <div>
            <Automatic>Used each night, and each time due reviews are started</Automatic>
          </div>
          <Field label="Screen staff members every (months)" htmlFor="auto-staff-months">
            <NumberInputField
              id="auto-staff-months"
              className="max-w-[10rem]"
              value={config.settings.staffScreeningMonths}
              disabled={readOnly}
              onValueChange={(v) =>
                edit((c) => {
                  c.settings.staffScreeningMonths = wholeNumber(v, 1, 60);
                })
              }
            />
          </Field>
          <div>
            <NotAutomatic />
            <p className="mt-1 text-[13px] text-nw-text-3">
              A staff member’s next report falls due by “Review every” under Ratings and due
              diligence for Staff members. Keep the two the same.
            </p>
          </div>
        </FormSection>

        <FormSection
          title="Sanctions and PEP screening"
          hint="Checking everyone again when a list changes."
        >
          <SwitchRow
            id="auto-rescreen"
            label="Screen every client and staff member again when any list changes"
            hint="The nightly job screens everyone against each list that changed since it was last screened. Switched off, a person starts it: after an upload you are offered “Screen everyone against this list now”."
            badge={<Automatic>{`Nightly at ${NIGHTLY_TIME}`}</Automatic>}
            checked={a.rescreenOnListChange}
            disabled={readOnly}
            onChange={(checked) => setAutomation('rescreenOnListChange', checked)}
          />
        </FormSection>

        <FormSection
          title="Changes on a client’s profile"
          hint="Start a new report straight away when one of these changes."
        >
          {TRIGGERS.map((t) => (
            <SwitchRow
              key={t.key}
              id={`auto-trigger-${t.key}`}
              label={t.label}
              badge={<NotAutomatic />}
              checked={a.triggers[t.key]}
              disabled={readOnly}
              onChange={(checked) =>
                edit((c) => {
                  c.automation.triggers[t.key] = checked;
                })
              }
            />
          ))}
          <p className="text-[13px] text-nw-text-3">
            Until this is automatic, start a new report from Reports when one of these changes.
            Where there is reason to doubt what a client told you before, identity and due diligence
            must be done again (FICA s21D).
          </p>
        </FormSection>

        <FormSection
          title="When a report is due"
          hint="What happens once a draft has been created."
        >
          <SwitchRow
            id="auto-copy-answers"
            label="Copy the last report’s answers into the draft"
            hint="The adviser confirms or changes each one."
            badge={<Automatic>Applied when a review draft is started</Automatic>}
            checked={a.copyLastAnswers}
            disabled={readOnly}
            onChange={(checked) => setAutomation('copyLastAnswers', checked)}
          />
          <SwitchRow
            id="auto-adviser-task"
            label="Add a task to the adviser’s to-do list"
            badge={<NotAutomatic />}
            checked={a.createAdviserTask}
            disabled={readOnly}
            onChange={(checked) => setAutomation('createAdviserTask', checked)}
          />
          <Field
            label="Tell the compliance officer when a report is this many days overdue"
            hint="Between 0 and 180 days. The nightly digest already tells approvers how many reviews are overdue, whatever this number says, and overdue reviews show on the Overview."
            htmlFor="auto-escalate-days"
          >
            <NumberInputField
              id="auto-escalate-days"
              className="max-w-[10rem]"
              value={a.escalateOverdueDays}
              disabled={readOnly}
              onValueChange={(v) => setAutomation('escalateOverdueDays', wholeNumber(v, 0, 180))}
            />
          </Field>
          <div>
            <NotAutomatic />
          </div>
        </FormSection>

        <FormSection
          title="New clients"
          hint="Stops a relationship from starting before the checks are done."
        >
          <SwitchRow
            id="auto-block-approval"
            label="Do not allow an application to be approved until a risk report is finalised"
            hint="Applications can still be approved without a report today, whatever this says."
            badge={<NotAutomatic />}
            checked={a.blockApprovalWithoutReport}
            disabled={readOnly}
            onChange={(checked) => setAutomation('blockApprovalWithoutReport', checked)}
          />
        </FormSection>
      </DsCard>

      {readOnly && (
        <Notice title="You can read these settings but not change them.">
          Ask an administrator for permission to edit Compliance.
        </Notice>
      )}

      {dirty && (
        <StickyFooter
          note={`Unsaved changes. Saving adds them to draft version ${config.version}, which must be approved under Configuration before it applies.`}
        >
          <DsButton onClick={() => void discardChanges()} disabled={save.isPending}>
            Discard changes
          </DsButton>
          <DsButton variant="primary" onClick={() => void saveNow()} disabled={save.isPending}>
            {save.isPending ? 'Saving' : 'Save draft'}
          </DsButton>
        </StickyFooter>
      )}
      {confirmDialog}
      {guard.leaveDialog}
    </div>
  );
}
