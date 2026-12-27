/**
 * What the screen says once a sanctions match is confirmed: the relationship
 * stops, and these are the steps the law asks for (FICA s26B and s28A).
 */
import { toast } from 'sonner';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  Notice,
  useConfirm,
} from '../../../../layout/page';
import {
  FIC_DEADLINE_DAYS,
  addBusinessDays,
  isEntityKind,
  saDate,
  type RiskReport,
} from '../../../../../../shared/compliance';
import { complianceApi, errorText } from '../../api';
import { formatDate, formatDateTime } from '../../format';
import { useReportMutation, useRmcp } from '../../hooks';
import type { CompliancePages } from '../../pages';
import { LinkButton } from './shared';

const DEADLINE_DAYS = FIC_DEADLINE_DAYS['Terrorist property'];

const stepsFor = (
  deadline: string,
  /** "this person", or for an entity report "this company, or the person the match is about". */
  who = 'this person',
): ReadonlyArray<{ title: string; text: string }> => [
  {
    title: 'Do not proceed.',
    text: `Do not start or continue the relationship, and do not accept any new business for ${who}.`,
  },
  {
    title: 'Freeze.',
    text: `Do not accept, pay out or move any money, policy or other property that belongs to ${who} or that they control.`,
  },
  {
    title: 'Report to the FIC.',
    text: `The compliance officer files a terrorist property report under section 28A of FICA within ${DEADLINE_DAYS} business days of the firm becoming aware${deadline ? `: by ${deadline}` : ''}.`,
  },
  {
    title: 'Do not tell the person.',
    text: 'Say only that the application is being processed. Telling them about the match or the report is an offence.',
  },
];

export function SanctionsStop({
  report,
  pages,
  canApprove,
}: {
  report: RiskReport;
  pages: CompliancePages;
  canApprove: boolean;
}) {
  const rmcp = useRmcp();
  const { confirm, confirmDialog } = useConfirm();
  const reopen = useReportMutation((hitId: string) => complianceApi.reopenHit(report.id, hitId));
  const matches = (report.screening?.hits ?? []).filter(
    (h) => h.listType === 'sanctions' && h.decision === 'confirmed',
  );
  const officer = rmcp.data?.live?.settings.complianceOfficer.trim();
  const confirmedAt =
    matches
      .map((h) => h.decidedAt)
      .filter(Boolean)
      .sort()[0] ?? '';
  const steps = stepsFor(
    confirmedAt ? formatDate(addBusinessDays(saDate(confirmedAt), DEADLINE_DAYS)) : '',
    isEntityKind(report.subjectKind)
      ? `this ${report.subjectKind}, or for the person the match is about`
      : undefined,
  );

  const reopenHit = async (hitId: string, name: string) => {
    const ok = await confirm({
      title: 'Reopen this decision?',
      description: `Do this only if “${name}” was confirmed by mistake. The report becomes a draft again and the match waits for a new decision. The reopening is recorded.`,
      confirmLabel: 'Reopen the decision',
    });
    if (!ok) return;
    reopen.mutate(hitId, {
      onSuccess: () => toast.success('Decision reopened. The report is a draft again.'),
      onError: (e) => toast.error(errorText(e)),
    });
  };

  return (
    <div className="grid gap-5">
      <Notice kind="error" title="Stop. A sanctions match is confirmed.">
        This report is locked and cannot be finalised.
      </Notice>

      <DsCard>
        <DsCardHead title="What to do now" />
        <DsCardBody className="grid gap-4">
          <ol className="grid list-decimal gap-3 pl-5 text-sm text-nw-text-2">
            {steps.map((s) => (
              <li key={s.title}>
                <span className="font-semibold text-nw-ink">{s.title}</span> {s.text}
              </li>
            ))}
          </ol>
          <div>
            <DsButton variant="primary" onClick={() => pages.openRegister('fic-reports')}>
              Raise the FIC report in Registers
            </DsButton>
          </div>
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead title="Internal alerts" />
        <DsCardBody className="grid gap-2 text-sm text-nw-text-2">
          <p>
            The match is written to the audit log as a critical event
            {report.subjectKind === 'individual'
              ? ', and the client’s profile now shows a confirmed sanctions match.'
              : '.'}
          </p>
          <p>
            When alerts are enabled, confirming a match requests tasks and email for compliance
            approvers. Delivery is not guaranteed. The system does not file the FIC report.
          </p>
          <p className="font-semibold text-nw-ink">
            Tell the compliance officer{officer ? `, ${officer},` : ''} now so the report to the FIC
            is made in time.
          </p>
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead
          title={matches.length === 1 ? 'The confirmed match' : 'The confirmed matches'}
        />
        <ul className="divide-y divide-nw-line-soft">
          {matches.map((hit) => (
            <li key={hit.id} className="grid gap-1 px-5 py-3 text-sm">
              <p className="font-semibold text-nw-ink">{hit.entryName}</p>
              {hit.concerns && (
                <p className="text-[13px] text-nw-text-2">
                  Matched with {hit.concerns.name} ({hit.concerns.role.toLowerCase()})
                </p>
              )}
              <p className="text-[13px] text-nw-text-3">
                Confirmed{hit.decidedBy ? ` by ${hit.decidedBy}` : ''}
                {hit.decidedAt ? ` on ${formatDateTime(hit.decidedAt)}` : ''}
                {hit.reason ? `: ${hit.reason}` : ''}
              </p>
              {canApprove && (
                <div>
                  <LinkButton
                    disabled={reopen.isPending}
                    onClick={() => void reopenHit(hit.id, hit.entryName)}
                  >
                    This was a mistake: reopen the decision
                  </LinkButton>
                </div>
              )}
            </li>
          ))}
        </ul>
        {!canApprove && (
          <p className="border-t border-nw-line-soft px-5 py-3 text-[13px] text-nw-text-3">
            If the match was confirmed by mistake, the key individual or compliance officer can
            reopen the decision.
          </p>
        )}
      </DsCard>
      {confirmDialog}
    </div>
  );
}
