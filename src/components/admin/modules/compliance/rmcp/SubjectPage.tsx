/**
 * One person's compliance record: the rating they hold, the due diligence that
 * rating requires and what is on file for each item, the relationship, every
 * risk report, their screening results, and the record made if the
 * relationship is declined or ended.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { ExternalLink, FileText, RotateCcw } from 'lucide-react';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsCount,
  DsMeta,
  DsPill,
  Notice,
} from '../../../layout/page';
import {
  RISK_BAND_LABELS,
  emptySubjectRecord,
  type RiskReport,
  type RmcpFramework,
  type SubjectRecord,
} from '../../../../../shared/compliance';
import {
  useComplianceAccess,
  useLists,
  useRmcp,
  useSubjectRecord,
  type ComplianceAccess,
} from '../hooks';
import { dueText, dueTone, formatDate, plural } from '../format';
import { usePageTitle } from '../pageTitle';
import type { CompliancePages, SubjectRef } from '../pages';
import { BackLink, BandPill, Facts, LoadFailed, LoadingRows, SectionRail } from '../parts';
import { usePeople, type Person } from '../subjects';
import { StartReportDialog } from './StartReportDialog';
import { maskIdNumber } from './report/reportModel';
import { DeclarationsSection, ReportsSection, ScreeningSection } from './subject/RecordSections';
import { EndRelationshipSection, RelationshipSection } from './subject/RelationshipSection';
import { RequirementsSection } from './subject/RequirementsSection';
import { recordHref } from './subject/recordHref';
import {
  checklistRows,
  isPep,
  latestFinalised,
  newestFirst,
  openReport,
  type ChecklistRow,
} from './subject/requirements';

type SectionId =
  'summary' | 'requirements' | 'relationship' | 'reports' | 'screening' | 'declarations' | 'ending';

export function SubjectPage({ subject, pages }: { subject: SubjectRef; pages: CompliancePages }) {
  const data = useSubjectRecord(subject.id, subject.kind);
  const { byId, staffName, isLoading: peopleLoading } = usePeople();
  const rmcp = useRmcp();
  const access = useComplianceAccess();

  const person = byId.get(subject.id) ?? null;
  const reports = data.data?.reports ?? [];
  const name = person?.name || reports[0]?.subjectName || (data.data ? 'Unknown person' : '');
  usePageTitle(name || undefined);

  if (data.isLoading || peopleLoading || rmcp.isLoading) {
    return (
      <div className="grid gap-3">
        <BackLink onClick={pages.close}>Back to people</BackLink>
        <LoadingRows rows={6} label="Loading the compliance record" />
      </div>
    );
  }
  if (!data.data) {
    return (
      <div className="grid gap-3">
        <BackLink onClick={pages.close}>Back to people</BackLink>
        <LoadFailed what="This compliance record" onRetry={() => void data.refetch()} />
      </div>
    );
  }

  const config = rmcp.data?.live ?? rmcp.data?.draft ?? null;
  return (
    <Record
      subject={subject}
      pages={pages}
      access={access}
      person={person}
      name={name}
      adviser={person ? staffName(person.adviserId) : ''}
      record={data.data.record ?? emptySubjectRecord(subject.id, subject.kind)}
      reports={newestFirst(reports)}
      framework={config?.frameworks[subject.kind] ?? null}
      version={config?.version ?? ''}
      retentionYears={config?.settings.retentionYears ?? 5}
      live={Boolean(rmcp.data?.live)}
    />
  );
}

function Record({
  subject,
  pages,
  access,
  person,
  name,
  adviser,
  record,
  reports,
  framework,
  version,
  retentionYears,
  live,
}: {
  subject: SubjectRef;
  pages: CompliancePages;
  access: ComplianceAccess;
  person: Person | null;
  name: string;
  adviser: string;
  record: SubjectRecord;
  /** Newest first. */
  reports: RiskReport[];
  framework: RmcpFramework | null;
  version: string;
  retentionYears: number;
  live: boolean;
}) {
  const lists = useLists();
  const [section, setSection] = useState<SectionId>('summary');
  const [starting, setStarting] = useState(false);

  const staff = subject.kind === 'staff';
  const firstName = name.split(' ')[0] || name;
  const latest = latestFinalised(reports);
  const open = openReport(reports);
  const band = latest?.band ?? null;
  const ended = Boolean(record.endedAt);
  const alerts = (lists.data?.alerts ?? []).filter((a) => a.subjectId === subject.id);
  // A sanctions match confirmed from a re-screening alert counts exactly as one
  // confirmed inside a report does.
  const sanctionedByAlert = alerts.some(
    (a) => a.status === 'confirmed' && a.listType === 'sanctions',
  );
  const stopped = reports[0]?.status === 'stopped' || sanctionedByAlert;
  // A report waiting for approval already proves identity and screening.
  const evidence = latest ?? reports.find((r) => r.status === 'awaiting_approval') ?? null;
  const rows = framework
    ? checklistRows(framework, band ?? evidence?.band ?? null, record, evidence)
    : [];
  const outstanding = rows.filter((r) => r.need === 'required' && r.status !== 'done');
  const openAlerts = alerts.filter((a) => a.status === 'open').length;
  const screened = reports.find((r) => r.screening) ?? null;
  const overdue = Boolean(latest?.nextReviewOn) && dueTone(latest?.nextReviewOn ?? '') === 'bad';

  const canStart = access.canCreate && live && person !== null && !ended && !open && !stopped;
  const startLabel = latest ? 'Start a review' : 'Start a report';
  const href = person ? recordHref(subject) : null;

  const sections: Array<{ id: SectionId; label: string; badge?: React.ReactNode }> = [
    { id: 'summary', label: 'Summary' },
    {
      id: 'requirements',
      label: staff ? 'Screening requirements' : 'Due diligence requirements',
      badge: outstanding.length ? <DsCount attention>{outstanding.length}</DsCount> : undefined,
    },
    ...(staff ? [] : [{ id: 'relationship' as const, label: 'Relationship' }]),
    { id: 'reports', label: 'Reports', badge: <DsCount>{reports.length}</DsCount> },
    {
      id: 'screening',
      label: 'Screening',
      badge: openAlerts ? <DsCount attention>{openAlerts}</DsCount> : undefined,
    },
    ...(staff
      ? []
      : [
          { id: 'declarations' as const, label: 'Declarations' },
          {
            id: 'ending' as const,
            label: ended ? 'Relationship ended' : 'Ending the relationship',
          },
        ]),
  ];

  const startButton = open ? (
    <DsButton variant="primary" onClick={() => pages.openReport(open.id)}>
      <FileText className="size-4" aria-hidden="true" />
      {open.status === 'draft' ? 'Continue the report' : 'Open the report awaiting approval'}
    </DsButton>
  ) : canStart ? (
    <DsButton variant="primary" onClick={() => setStarting(true)}>
      <RotateCcw className="size-4" aria-hidden="true" />
      {startLabel}
    </DsButton>
  ) : null;

  return (
    <div className="grid gap-5">
      <BackLink onClick={pages.close}>Back to people</BackLink>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-semibold text-nw-ink">{name}</h1>
          <p className="mt-1 text-sm text-nw-text-2">
            {[
              staff ? `Staff · ${person?.roleLabel || 'Staff member'}` : 'Client',
              !staff && adviser && `adviser ${adviser}`,
              person?.idNumber && `ID ${maskIdNumber(person.idNumber)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <BandPill band={band} />
            {latest?.nextReviewOn && (
              <DsPill tone={dueTone(latest.nextReviewOn)}>
                {dueTone(latest.nextReviewOn) === 'neutral'
                  ? `Next review ${formatDate(latest.nextReviewOn)}`
                  : `Review: ${dueText(latest.nextReviewOn).toLowerCase()}`}
              </DsPill>
            )}
            {ended && <DsPill tone="bad">Relationship ended</DsPill>}
            {stopped && (
              <DsPill tone="bad">{sanctionedByAlert ? 'Sanctions match' : 'Report stopped'}</DsPill>
            )}
            {isPep(latest) && <DsPill tone="warn">Politically exposed</DsPill>}
            {record.closeMonitoring && <DsPill tone="info">Close monitoring</DsPill>}
            {openAlerts > 0 && (
              <DsPill tone="bad">{plural(openAlerts, 'screening alert')} open</DsPill>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {href && (
            <Link to={href} className="ds-btn">
              <ExternalLink className="size-4" aria-hidden="true" />
              {staff ? 'Open in Personnel' : 'Open the client record'}
            </Link>
          )}
          {latest && (
            <DsButton onClick={() => pages.openReport(latest.id)}>Open latest report</DsButton>
          )}
          {startButton}
        </div>
      </div>

      {ended && (
        <Notice
          kind="error"
          title={`The relationship was declined or ended on ${formatDate(record.endedAt)}.`}
        >
          {record.endedReason || 'No reason was recorded.'} No new business may be done for{' '}
          {firstName} (FICA s21E).
        </Notice>
      )}
      {stopped && (
        <Notice
          kind="error"
          title={
            sanctionedByAlert
              ? 'A sanctions match was confirmed for this person when the lists were re-screened.'
              : 'The latest report was stopped: a sanctions match was confirmed.'
          }
          action={
            <button
              type="button"
              className="text-sm font-semibold underline"
              onClick={() => pages.openReport(reports[0].id)}
            >
              Open {reports[0].number}
            </button>
          }
        >
          Do not start or continue the relationship, and do not tell the person why (FICA s26B and
          s29).
        </Notice>
      )}
      {!person && (
        <Notice title={`This person is no longer in the ${staff ? 'staff' : 'client'} list.`}>
          Their compliance record and reports are kept. A new report cannot be started for them.
        </Notice>
      )}
      {!live && (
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
          Risk reports can start once the key individual approves the first version.
        </Notice>
      )}
      {!ended && outstanding.length > 0 && (
        <Notice
          kind="attention"
          title={`${outstanding.length} ${outstanding.length === 1 ? 'requirement is' : 'requirements are'} outstanding.`}
          action={
            section === 'requirements' ? undefined : (
              <button
                type="button"
                className="text-sm font-semibold underline"
                onClick={() => setSection('requirements')}
              >
                See what is missing
              </button>
            )
          }
        >
          {staff
            ? 'This person should not deal with clients until screening is complete (FIC Directive 8).'
            : latest
              ? 'Do not take on new business for this client until these are done. Nothing blocks it automatically.'
              : 'The relationship cannot be approved until these are done.'}
        </Notice>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <SectionRail
          label="Compliance record sections"
          sections={sections}
          value={section}
          onChange={setSection}
        />

        <div className="grid min-w-0 gap-5">
          {section === 'summary' && (
            <SummarySection
              staff={staff}
              person={person}
              adviser={adviser}
              record={record}
              latest={latest}
              open={open}
              reportCount={reports.length}
              framework={framework}
              overdue={overdue}
              outstanding={outstanding}
              ended={ended}
              retentionYears={retentionYears}
              onOpenReport={pages.openReport}
              onOpenRequirements={() => setSection('requirements')}
            />
          )}
          {section === 'requirements' && (
            <RequirementsSection
              subject={subject}
              staff={staff}
              band={band}
              version={version || '–'}
              rows={rows}
              latest={latest}
              ended={ended}
              access={access}
              onOpenReport={pages.openReport}
              onStartReport={canStart ? () => setStarting(true) : undefined}
              onOpenRelationship={() => setSection('relationship')}
            />
          )}
          {section === 'relationship' && !staff && (
            <RelationshipSection
              subject={subject}
              record={record}
              firstName={firstName}
              access={access}
            />
          )}
          {section === 'reports' && (
            <ReportsSection
              reports={reports}
              onOpen={pages.openReport}
              action={
                canStart ? (
                  <DsButton size="sm" onClick={() => setStarting(true)}>
                    {startLabel}
                  </DsButton>
                ) : undefined
              }
            />
          )}
          {section === 'screening' && (
            <ScreeningSection
              screened={screened}
              alerts={alerts}
              staff={staff}
              onOpenReport={pages.openReport}
              onOpenLists={() => pages.openRmcp('lists')}
            />
          )}
          {section === 'declarations' && !staff && (
            <DeclarationsSection firstName={firstName} href={href} />
          )}
          {section === 'ending' && !staff && (
            <EndRelationshipSection
              subject={subject}
              record={record}
              name={name}
              retentionYears={retentionYears}
              access={access}
            />
          )}
        </div>
      </div>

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

/** The rating, what is still missing, and who the person is. */
function SummarySection({
  staff,
  person,
  adviser,
  record,
  latest,
  open,
  reportCount,
  framework,
  overdue,
  outstanding,
  ended,
  retentionYears,
  onOpenReport,
  onOpenRequirements,
}: {
  staff: boolean;
  person: Person | null;
  adviser: string;
  record: SubjectRecord;
  latest: RiskReport | null;
  open: RiskReport | null;
  reportCount: number;
  framework: RmcpFramework | null;
  overdue: boolean;
  outstanding: ChecklistRow[];
  ended: boolean;
  retentionYears: number;
  onOpenReport: (id: string) => void;
  onOpenRequirements: () => void;
}) {
  const rule = latest?.band && framework ? framework.bandRules[latest.band] : null;
  const raised =
    latest?.band && latest.scoreBand && latest.band !== latest.scoreBand
      ? `Changed from ${RISK_BAND_LABELS[latest.scoreBand].toLowerCase()} by ${latest.approvedBy || latest.finalisedBy || 'the adviser'}${latest.note ? `: ${latest.note}` : '.'}`
      : '';
  return (
    <>
      <DsCard>
        <DsCardHead
          title={staff ? 'Screening result' : 'Risk rating'}
          actions={<BandPill band={latest?.band ?? null} />}
        />
        <DsCardBody className="grid gap-4">
          {latest ? (
            <>
              <p className="flex items-baseline gap-2">
                <b className="font-mono text-3xl font-semibold text-nw-ink">
                  {latest.score ?? '–'}
                </b>
                <DsMeta>of 100</DsMeta>
              </p>
              <Facts
                items={[
                  {
                    label: staff ? 'Screening level' : 'Due diligence',
                    value: rule?.dueDiligence ?? '–',
                  },
                  {
                    label: 'Last report',
                    value: formatDate(latest.finalisedAt || latest.updatedAt),
                  },
                  {
                    label: 'Next review',
                    value: latest.nextReviewOn ? (
                      <span className={overdue ? 'font-semibold text-red-700' : undefined}>
                        {formatDate(latest.nextReviewOn)}
                        {dueTone(latest.nextReviewOn) === 'neutral'
                          ? ''
                          : ` · ${dueText(latest.nextReviewOn).toLowerCase()}`}
                      </span>
                    ) : (
                      'Not set'
                    ),
                  },
                  {
                    label: 'Report',
                    value: (
                      <button
                        type="button"
                        className="font-mono font-semibold text-nw-violet underline underline-offset-2"
                        onClick={() => onOpenReport(latest.id)}
                      >
                        {latest.number}
                      </button>
                    ),
                  },
                ]}
              />
              {raised && <DsMeta>{raised}</DsMeta>}
            </>
          ) : (
            <div>
              <p className="text-sm text-nw-ink">Not rated yet.</p>
              <DsMeta>
                {open
                  ? open.status === 'awaiting_approval'
                    ? `Report ${open.number} is waiting for approval.`
                    : `Report ${open.number} is in progress.`
                  : reportCount
                    ? 'No report has been finalised.'
                    : 'No risk report has been started.'}
              </DsMeta>
            </div>
          )}
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead
          title="Still to do"
          actions={
            outstanding.length ? (
              <DsPill tone="warn">{outstanding.length} outstanding</DsPill>
            ) : (
              <DsPill tone="ok">Nothing outstanding</DsPill>
            )
          }
        />
        {outstanding.length === 0 ? (
          <DsCardBody>
            <p className="text-sm text-nw-text-2">
              {framework
                ? 'Everything this rating requires is on file.'
                : 'The RMCP has no requirements to check against yet.'}
            </p>
          </DsCardBody>
        ) : (
          <>
            <ul className="m-0 list-none p-0" aria-label="Outstanding requirements">
              {outstanding.map((row) => (
                <li key={row.id} className="ds-todo-row">
                  <div className="grow">
                    <b>{row.name}</b>
                    <DsMeta className="block">
                      {row.basis} ·{' '}
                      {row.status === 'waiting'
                        ? row.evidence || 'Waiting'
                        : row.status === 'expired'
                          ? 'Out of date'
                          : 'Not done yet'}
                    </DsMeta>
                  </div>
                </li>
              ))}
            </ul>
            {!ended && (
              <DsCardBody>
                <DsButton size="sm" onClick={onOpenRequirements}>
                  Open the requirements
                </DsButton>
              </DsCardBody>
            )}
          </>
        )}
      </DsCard>

      <DsCard>
        <DsCardHead title={staff ? 'About this staff member' : 'About this client'} />
        <DsCardBody className="grid gap-3">
          <Facts
            items={
              staff
                ? [
                    { label: 'Role', value: person?.roleLabel || 'Not recorded' },
                    { label: 'Email', value: person?.email || 'Not recorded' },
                    {
                      label: 'Records kept until',
                      value: `${retentionYears} years after they leave`,
                    },
                    {
                      label: 'Screened under',
                      value: 'FIC Directive 8: competence and integrity',
                    },
                  ]
                : [
                    { label: 'Adviser', value: adviser || 'Not recorded' },
                    { label: 'Email', value: person?.email || 'Not recorded' },
                    { label: 'Occupation', value: person?.occupation || 'Not recorded' },
                    { label: 'Address', value: person?.address || 'Not recorded' },
                    {
                      label: 'Closer monitoring',
                      value: record.closeMonitoring ? 'Switched on' : 'Not switched on',
                    },
                    {
                      label: 'Records kept until',
                      value: `${retentionYears} years after the relationship ends`,
                    },
                  ]
            }
          />
          <DsMeta>
            {staff
              ? 'Fit and proper details, training and documents are kept on the staff record in Personnel.'
              : 'Personal details, policies and documents are kept on the client record.'}
          </DsMeta>
        </DsCardBody>
      </DsCard>
    </>
  );
}
