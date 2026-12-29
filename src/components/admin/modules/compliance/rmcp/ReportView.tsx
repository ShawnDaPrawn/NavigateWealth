/**
 * A risk report once it has left the wizard: waiting for approval, finalised,
 * or stopped. The four-page document is the record; the toolbar downloads or
 * prints it, and an approver decides on a report that is waiting.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Check, Download, Printer, RotateCcw, ShieldAlert, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../../../../ui/utils';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  Notice,
  useConfirm,
} from '../../../layout/page';
import {
  REPORT_STATUS_LABELS,
  RISK_BAND_LABELS,
  type RiskReport,
} from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import {
  useComplianceAccess,
  useReportMutation,
  useRmcp,
  useRmcpVersion,
  useSubjectRecord,
} from '../hooks';
import { daysUntil, formatDate } from '../format';
import { usePageTitle } from '../pageTitle';
import type { CompliancePages } from '../pages';
import { BackLink, BandPill, LoadFailed, LoadingRows, StatusPill } from '../parts';
import { useSubjects } from '../entities';
import { StartReportDialog } from './StartReportDialog';
import { ApproveDialog, SendBackDialog } from './report/ReportDialogs';
import { ReportSheets } from './report/ReportDocument';
import { loadReportLogo } from './report/logo';
import {
  REPORT_PAGE_TITLES,
  buildReportModel,
  reportFileName,
  type ReportModel,
} from './report/reportModel';
import { latestFinalised, newestFirst } from './subject/requirements';

const PRINT_CLASS = 'cmp-printing';

/**
 * Printing shows only the report: the four pages are copied to the end of the
 * document while it prints and everything else is hidden, so no scrolling
 * panel of the admin shell can clip them.
 */
const PRINT_CSS = `
.cmp-print-root { display: none; }
@media print {
  @page { size: A4; margin: 12mm; }
  html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
  body.${PRINT_CLASS} > *:not(.cmp-print-root) { display: none !important; }
  body.${PRINT_CLASS} > .cmp-print-root { display: block !important; }
  .cmp-print-root > div { display: block !important; }
  .cmp-print-root .cmp-sheet {
    box-shadow: none !important; max-width: none !important; min-height: 0 !important;
    padding: 0 !important; margin: 0 !important; break-after: page;
  }
  .cmp-print-root .cmp-sheet:last-child { break-after: auto; }
  .cmp-print-root * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;

type PageChoice = 0 | 1 | 2 | 3 | 'all';

export function ReportView({ report, pages }: { report: RiskReport; pages: CompliancePages }) {
  usePageTitle(report.number);
  const access = useComplianceAccess();
  const { byId, entityById, staffName } = useSubjects();
  const versioned = useRmcpVersion(report.rmcpVersion || null);
  const rmcp = useRmcp();
  const subject = useSubjectRecord(report.subjectId, report.subjectKind);

  const person = byId.get(report.subjectId) ?? null;
  // Only read for a company or trust report with no frozen copy of its own.
  const entity = entityById.get(report.subjectId) ?? null;
  // The configuration the report was scored under; the live one if that
  // version can no longer be read.
  const config = versioned.data ?? rmcp.data?.live ?? rmcp.data?.draft ?? null;
  const framework = config?.frameworks[report.subjectKind] ?? null;
  const record = subject.data?.record ?? null;
  const adviserName = person ? staffName(person.adviserId) : '';
  const retentionYears = config?.settings.retentionYears;

  const model = useMemo(
    () =>
      framework
        ? buildReportModel(report, framework, person, {
            record,
            retentionYears,
            adviserName,
            entity,
          })
        : null,
    [report, framework, person, record, retentionYears, adviserName, entity],
  );

  if (!model || !framework) {
    return (
      <div className="grid gap-3">
        <BackLink onClick={pages.close}>Back to reports</BackLink>
        {versioned.isLoading || rmcp.isLoading ? (
          <LoadingRows rows={6} label="Loading the report" />
        ) : (
          <LoadFailed
            what={`RMCP version ${report.rmcpVersion || 'for this report'}`}
            onRetry={() => {
              void versioned.refetch();
              void rmcp.refetch();
            }}
          />
        )}
      </div>
    );
  }

  return (
    <ReportScreen
      model={model}
      pages={pages}
      access={access}
      usedLiveConfig={Boolean(report.rmcpVersion) && !versioned.data && !versioned.isLoading}
      approverName={config?.settings.approver ?? ''}
      otherReports={subject.data?.reports ?? []}
      download={async () => {
        const [{ buildReportPdf }, logo] = await Promise.all([
          import('./report/reportPdf'),
          loadReportLogo(),
        ]);
        const doc = await buildReportPdf(report, framework, person, {
          record,
          retentionYears,
          adviserName,
          entity,
          logo: logo ?? undefined,
        });
        doc.save(reportFileName(model));
      }}
    />
  );
}

function ReportScreen({
  model,
  pages,
  access,
  usedLiveConfig,
  approverName,
  otherReports,
  download,
}: {
  model: ReportModel;
  pages: CompliancePages;
  access: ReturnType<typeof useComplianceAccess>;
  usedLiveConfig: boolean;
  approverName: string;
  otherReports: RiskReport[];
  download: () => Promise<void>;
}) {
  const { report } = model;
  const { byId } = useSubjects();
  const person = byId.get(report.subjectId) ?? null;
  const [page, setPage] = useState<PageChoice>(0);
  const [printing, setPrinting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [approving, setApproving] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);
  const [starting, setStarting] = useState(false);

  // The print copy is made just before the browser lays the page out, whether
  // printing starts from the button or from the browser's own menu.
  useEffect(() => {
    const before = () => {
      document.body.classList.add(PRINT_CLASS);
      flushSync(() => setPrinting(true));
    };
    const after = () => {
      document.body.classList.remove(PRINT_CLASS);
      setPrinting(false);
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      document.body.classList.remove(PRINT_CLASS);
    };
  }, []);

  const print = () => {
    document.body.classList.add(PRINT_CLASS);
    flushSync(() => setPrinting(true));
    window.print();
  };

  const downloadPdf = async () => {
    setDownloading(true);
    try {
      await download();
    } catch {
      toast.error('The PDF could not be created. Try again.');
    } finally {
      setDownloading(false);
    }
  };

  const waiting = report.status === 'awaiting_approval';
  const stopped = report.status === 'stopped';
  const finalised = report.status === 'finalised';
  const current = latestFinalised(otherReports);
  const superseded = finalised && current !== null && current.id !== report.id;
  const overdue =
    finalised && !superseded && Boolean(report.nextReviewOn) && daysUntil(report.nextReviewOn) < 0;
  const canStart = access.canCreate && person !== null && !stopped;
  const approver = approverName || model.rule.approver;
  const titles = REPORT_PAGE_TITLES(model.staff);
  const history = newestFirst(otherReports);
  const sanctions = model.tiles.find((t) => t.label === 'Sanctions')?.value ?? '–';

  const startButton = canStart && (
    <DsButton variant={overdue ? 'primary' : 'default'} onClick={() => setStarting(true)}>
      <RotateCcw className="size-4" aria-hidden="true" />
      {overdue ? 'Start review' : 'Start a new report'}
    </DsButton>
  );

  return (
    <div className="grid gap-5">
      <style>{PRINT_CSS}</style>
      <BackLink onClick={pages.close}>Back to reports</BackLink>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-semibold text-nw-ink">{model.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-nw-text-2">
            <span className="font-mono">{report.number}</span>
            <StatusPill status={report.status} />
            {!stopped && !waiting && <BandPill band={model.band} />}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DsButton onClick={() => void downloadPdf()} disabled={downloading}>
            <Download className="size-4" aria-hidden="true" />
            {downloading ? 'Preparing' : 'Download PDF'}
          </DsButton>
          <DsButton onClick={print}>
            <Printer className="size-4" aria-hidden="true" />
            Print
          </DsButton>
          <DsButton
            onClick={() => pages.openSubject({ kind: report.subjectKind, id: report.subjectId })}
          >
            <UserRound className="size-4" aria-hidden="true" />
            Open {model.staff ? 'staff' : model.entityKind || 'client'} record
          </DsButton>
          {!waiting && startButton}
          {waiting && access.canApprove && (
            <>
              <DsButton onClick={() => setSendingBack(true)}>Send back</DsButton>
              <DsButton variant="primary" onClick={() => setApproving(true)}>
                <Check className="size-4" aria-hidden="true" />
                Approve report
              </DsButton>
            </>
          )}
        </div>
      </div>

      {waiting &&
        (access.canApprove ? (
          <Notice kind="attention" title="This report is waiting for your approval.">
            The rating does not take effect, and new business should not be submitted, until it is
            approved.
          </Notice>
        ) : (
          <Notice kind="attention" title={`Waiting for ${approver} to approve.`}>
            Only the key individual or compliance officer can approve this report. The rating does
            not take effect until then.
          </Notice>
        ))}
      {overdue && (
        <Notice
          kind="attention"
          title={`This rating expired on ${formatDate(report.nextReviewOn)}.`}
        >
          A new report is needed.
        </Notice>
      )}
      {superseded && current && (
        <Notice
          title="A newer report sets the current rating."
          action={
            <button
              type="button"
              className="text-sm font-semibold underline"
              onClick={() => pages.openReport(current.id)}
            >
              Open {current.number}
            </button>
          }
        >
          This one is kept as a record.
        </Notice>
      )}
      {usedLiveConfig && (
        <Notice title={`RMCP version ${report.rmcpVersion} could not be loaded.`}>
          The questions and requirements below are shown from the current configuration. The score
          and rating are the ones saved on the report.
        </Notice>
      )}
      {stopped && <StoppedPanel model={model} canApprove={access.canApprove} />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid min-w-0 gap-4">
          <div
            role="group"
            aria-label="Report pages"
            className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
          >
            {titles.map((title, i) => (
              <button
                key={title}
                type="button"
                aria-pressed={page === i}
                className={cn('ds-chip min-h-[44px] shrink-0 sm:min-h-0', page === i && 'on')}
                onClick={() => setPage(i as PageChoice)}
              >
                {i + 1}. {title}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={page === 'all'}
              className={cn('ds-chip min-h-[44px] shrink-0 sm:min-h-0', page === 'all' && 'on')}
              onClick={() => setPage('all')}
            >
              All pages
            </button>
          </div>
          <ReportSheets model={model} page={page === 'all' ? undefined : page} />
        </div>

        <div className="grid content-start gap-5">
          <DsCard>
            <DsCardHead
              as="h3"
              title={
                model.staff
                  ? 'On the staff record'
                  : model.entityKind
                    ? `On the ${model.entityKind}’s record`
                    : 'On the client’s profile'
              }
              actions={
                <DsButton
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    pages.openSubject({ kind: report.subjectKind, id: report.subjectId })
                  }
                >
                  Open
                </DsButton>
              }
            />
            <DsCardBody>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                {(
                  [
                    [
                      'Risk rating',
                      stopped
                        ? 'None: report stopped'
                        : waiting
                          ? 'Updates on approval'
                          : RISK_BAND_LABELS[model.band],
                    ],
                    ['Sanctions result', sanctions],
                    ['Last review', model.date],
                    ['Next review', model.outcome[2]?.value ?? '–'],
                    [
                      'Requirements',
                      `${model.requirementsMet.done} of ${model.requirementsMet.required} met`,
                    ],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="text-nw-text-3">{label}</dt>
                    <dd className="text-right font-medium text-nw-ink">{value}</dd>
                  </div>
                ))}
              </dl>
              {!person && (
                <p className="mt-3 text-[13px] text-nw-text-3">
                  {model.entityKind
                    ? `This ${model.entityKind} is no longer on record.`
                    : `This person is no longer in the ${model.staff ? 'staff' : 'client'} list.`}{' '}
                  The report is kept as a record.
                </p>
              )}
            </DsCardBody>
          </DsCard>

          <DsCard>
            <DsCardHead as="h3" title={`Reports for ${model.firstName}`} />
            {history.length === 0 ? (
              <DsCardBody>
                <DsMeta>This is the only report.</DsMeta>
              </DsCardBody>
            ) : (
              history.map((other) =>
                other.id === report.id ? (
                  <div key={other.id} className="ds-todo-row">
                    <div className="grow">
                      <b className="font-mono">{other.number}</b>
                      <DsMeta>
                        {formatDate(other.finalisedAt || other.updatedAt)} · this report
                      </DsMeta>
                    </div>
                    <BandPill band={other.band} />
                  </div>
                ) : (
                  <button
                    key={other.id}
                    type="button"
                    className="ds-todo-row w-full text-left"
                    onClick={() => pages.openReport(other.id)}
                  >
                    <div className="grow">
                      <b className="font-mono">{other.number}</b>
                      <DsMeta>
                        {formatDate(other.finalisedAt || other.updatedAt)} ·{' '}
                        {REPORT_STATUS_LABELS[other.status]}
                      </DsMeta>
                    </div>
                    <BandPill band={other.band} />
                  </button>
                ),
              )
            )}
          </DsCard>
        </div>
      </div>

      {printing &&
        createPortal(
          <div className="cmp-print-root" data-testid="report-print-copy">
            <ReportSheets model={model} />
          </div>,
          document.body,
        )}

      <ApproveDialog open={approving} onOpenChange={setApproving} model={model} />
      <SendBackDialog
        open={sendingBack}
        onOpenChange={setSendingBack}
        model={model}
        onSent={() => pages.close()}
      />
      {person && (
        <StartReportDialog
          open={starting}
          onOpenChange={setStarting}
          pages={pages}
          preset={person}
        />
      )}
    </div>
  );
}

/** Why a report stopped and what the law now requires of the firm. */
function StoppedPanel({ model, canApprove }: { model: ReportModel; canApprove: boolean }) {
  const { report } = model;
  const { confirm, confirmDialog } = useConfirm();
  const reopen = useReportMutation((hitId: string) => complianceApi.reopenHit(report.id, hitId));
  const reopenDecision = async (hitId: string, entry: string) => {
    const ok = await confirm({
      title: 'Reopen this decision?',
      description: `The match with ${entry} goes back to waiting for a decision and the report becomes a draft again. Do this only if the match was confirmed by mistake. It is recorded in the history.`,
      confirmLabel: 'Reopen decision',
    });
    if (!ok) return;
    reopen.mutate(hitId, {
      onSuccess: () => toast.success('Decision reopened. The report is a draft again.'),
      onError: (e) => toast.error(errorText(e)),
    });
  };
  const confirmed =
    report.screening?.hits.filter(
      (h) => h.listType === 'sanctions' && h.decision === 'confirmed',
    ) ?? [];
  const lists = new Map(report.screening?.lists.map((l) => [l.listId, l.name]) ?? []);
  return (
    <DsCard className="border-red-200">
      <DsCardHead
        title={
          <span className="flex items-center gap-2 text-red-800">
            <ShieldAlert className="size-4" aria-hidden="true" />
            This report was stopped: a sanctions match was confirmed
          </span>
        }
      />
      <DsCardBody className="grid gap-4 text-sm text-nw-text-2">
        {confirmed.map((hit) => (
          <p key={hit.id}>
            <b className="text-nw-ink">{hit.entryName}</b> on{' '}
            {lists.get(hit.listId) ?? 'a sanctions list'} was confirmed as{' '}
            {hit.concerns
              ? `${hit.concerns.name} (${hit.concerns.role.toLowerCase()})`
              : 'the same person'}{' '}
            by {hit.decidedBy || 'an adviser'}
            {hit.decidedAt ? ` on ${formatDate(hit.decidedAt)}` : ''}
            {hit.reason ? `: ${hit.reason}` : '.'}
            {canApprove && (
              <>
                {' '}
                <button
                  type="button"
                  className="font-semibold text-nw-violet underline underline-offset-2"
                  disabled={reopen.isPending}
                  onClick={() => void reopenDecision(hit.id, hit.entryName)}
                >
                  Reopen this decision
                </button>
              </>
            )}
          </p>
        ))}
        <div>
          <h3 className="mb-2 text-sm font-semibold text-nw-ink">What must happen now</h3>
          <ul className="grid list-disc gap-1.5 pl-5">
            <li>
              Do not start or continue the relationship, and do not process any transaction, payment
              or instruction for this person (FICA s26B).
            </li>
            <li>
              Tell the compliance officer today. They decide what must be reported to the Financial
              Intelligence Centre (FICA s28A and s29).
            </li>
            <li>
              Do not tell the person, or anyone outside the firm, why the relationship cannot go
              ahead or that a report may be made. Tipping off is an offence (FICA s29).
            </li>
            <li>
              Keep this report and everything it refers to. No rating was given and nothing was
              written to the profile as approved.
            </li>
          </ul>
        </div>
        {!canApprove && (
          <p className="text-[13px] text-nw-text-3">
            If the match was confirmed by mistake, the key individual or compliance officer can
            reopen the decision.
          </p>
        )}
        {confirmDialog}
      </DsCardBody>
    </DsCard>
  );
}
