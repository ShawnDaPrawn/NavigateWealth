/**
 * One company's or trust's compliance record: its details, the people behind
 * it and who the beneficial owners are, the due diligence its rating requires,
 * the relationship, every risk report, its screening results, and the record
 * made if the relationship is declined or ended.
 *
 * The record lives in Compliance only. Nothing is checked against CIPC or the
 * Master's Office.
 */
import { useEffect, useMemo, useState } from 'react';
import { FileText, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsCount,
  DsMeta,
  DsPill,
  Notice,
  useConfirm,
} from '../../../layout/page';
import {
  beneficialOwners,
  emptySubjectRecord,
  entityIdOfSubject,
  ownershipIncomplete,
  registrationLabel,
  validateEntityDetails,
  type ComplianceEntity,
  type EntityDetails,
  type EntityKind,
  type RiskReport,
  type RmcpFramework,
  type SubjectRecord,
} from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import { entityToPerson } from '../entities';
import {
  useComplianceAccess,
  useComplianceMutation,
  useEntityRecords,
  useLists,
  useRmcp,
  useSubjectRecord,
  type ComplianceAccess,
} from '../hooks';
import { dueText, dueTone, formatDate, plural } from '../format';
import { usePageTitle } from '../pageTitle';
import type { CompliancePages, SubjectRef } from '../pages';
import { BackLink, BandPill, Facts, LoadFailed, LoadingRows, SectionRail } from '../parts';
import { usePeople } from '../subjects';
import { StartReportDialog } from './StartReportDialog';
import { EntityDetailsForm } from './entity/EntityDetailsForm';
import { PeopleBehindSection } from './entity/PeopleBehindSection';
import { detailsOf, kindWord } from './entity/entityHelpers';
import { ReportsSection, ScreeningSection } from './subject/RecordSections';
import { EndRelationshipSection, RelationshipSection } from './subject/RelationshipSection';
import { RequirementsSection } from './subject/RequirementsSection';
import {
  checklistRows,
  isPep,
  latestFinalised,
  newestFirst,
  openReport,
} from './subject/requirements';

type SectionId =
  | 'summary'
  | 'details'
  | 'people'
  | 'requirements'
  | 'relationship'
  | 'reports'
  | 'screening'
  | 'ending';

export function EntityPage({ subject, pages }: { subject: SubjectRef; pages: CompliancePages }) {
  const kind = subject.kind as EntityKind;
  const data = useSubjectRecord(subject.id, subject.kind);
  const entities = useEntityRecords();
  const rmcp = useRmcp();
  const access = useComplianceAccess();

  const entity = entities.data?.find((e) => e.id === subject.id && e.kind === kind) ?? null;
  const reports = data.data?.reports ?? [];
  const name = entity?.name || reports[0]?.subjectName || '';
  usePageTitle(name || undefined);

  const back = <BackLink onClick={pages.close}>Back to people</BackLink>;
  if (data.isLoading || entities.isLoading || rmcp.isLoading) {
    return (
      <div className="grid gap-3">
        {back}
        <LoadingRows rows={6} label="Loading the compliance record" />
      </div>
    );
  }
  if (!data.data || entities.isError) {
    return (
      <div className="grid gap-3">
        {back}
        <LoadFailed
          what="This compliance record"
          onRetry={() => {
            void data.refetch();
            void entities.refetch();
          }}
        />
      </div>
    );
  }
  if (!entity) {
    return (
      <div className="grid gap-4">
        {back}
        <Notice title={`This ${kindWord(kind)} is no longer on record.`}>
          {reports.length
            ? `Its ${plural(reports.length, 'risk report')} ${reports.length === 1 ? 'is' : 'are'} kept under Reports.`
            : 'It may have been removed because it was added by mistake.'}
        </Notice>
        {reports.length > 0 && (
          <ReportsSection reports={newestFirst(reports)} onOpen={pages.openReport} />
        )}
      </div>
    );
  }

  const config = rmcp.data?.live ?? rmcp.data?.draft ?? null;
  return (
    <Record
      key={entity.id}
      subject={subject}
      entity={entity}
      pages={pages}
      access={access}
      record={data.data.record ?? emptySubjectRecord(subject.id, subject.kind)}
      reports={newestFirst(reports)}
      framework={config?.frameworks[subject.kind] ?? null}
      version={config?.version ?? ''}
      retentionYears={config?.settings.retentionYears ?? 5}
      live={Boolean(rmcp.data?.live)}
      frameworkLive={rmcp.data?.live?.frameworks[subject.kind]?.status === 'live'}
    />
  );
}

function Record({
  subject,
  entity,
  pages,
  access,
  record,
  reports,
  framework,
  version,
  retentionYears,
  live,
  frameworkLive,
}: {
  subject: SubjectRef;
  entity: ComplianceEntity;
  pages: CompliancePages;
  access: ComplianceAccess;
  record: SubjectRecord;
  /** Newest first. */
  reports: RiskReport[];
  framework: RmcpFramework | null;
  version: string;
  retentionYears: number;
  /** An RMCP version has been approved. */
  live: boolean;
  /** The approved version has this kind's framework switched on. */
  frameworkLive: boolean;
}) {
  const lists = useLists();
  const { staffName } = usePeople();
  const [section, setSection] = useState<SectionId>('summary');
  const [starting, setStarting] = useState(false);

  const word = kindWord(entity.kind);
  const latest = latestFinalised(reports);
  const open = openReport(reports);
  const band = latest?.band ?? null;
  const ended = Boolean(record.endedAt) || entity.status === 'ended';
  // Alerts on the entity itself and on the people behind it.
  const alerts = (lists.data?.alerts ?? []).filter(
    (a) => entityIdOfSubject(a.subjectId) === entity.id,
  );
  const sanctionedByAlert = alerts.some(
    (a) => a.status === 'confirmed' && a.listType === 'sanctions',
  );
  const stopped = reports[0]?.status === 'stopped' || sanctionedByAlert;
  const evidence = latest ?? reports.find((r) => r.status === 'awaiting_approval') ?? null;
  const rows = framework
    ? checklistRows(framework, band ?? evidence?.band ?? null, record, evidence)
    : [];
  const outstanding = rows.filter((r) => r.need === 'required' && r.status !== 'done');
  const openAlerts = alerts.filter((a) => a.status === 'open').length;
  const screened = reports.find((r) => r.screening) ?? null;
  const ownership = beneficialOwners(entity);
  const incomplete = ownershipIncomplete(entity);
  const adviser = staffName(entity.adviserId);

  const canStart = access.canCreate && live && frameworkLive && !ended && !open && !stopped;
  const startLabel = latest ? 'Start a review' : 'Start a report';

  const sections: Array<{ id: SectionId; label: string; badge?: React.ReactNode }> = [
    { id: 'summary', label: 'Summary' },
    { id: 'details', label: 'Details' },
    {
      id: 'people',
      label: 'People behind it',
      badge: incomplete ? (
        <DsCount attention>{Math.max(1, ownership.gaps.length)}</DsCount>
      ) : (
        <DsCount>{entity.relatedPersons.length}</DsCount>
      ),
    },
    {
      id: 'requirements',
      label: 'Due diligence requirements',
      badge: outstanding.length ? <DsCount attention>{outstanding.length}</DsCount> : undefined,
    },
    { id: 'relationship', label: 'Relationship' },
    { id: 'reports', label: 'Reports', badge: <DsCount>{reports.length}</DsCount> },
    {
      id: 'screening',
      label: 'Screening',
      badge: openAlerts ? <DsCount attention>{openAlerts}</DsCount> : undefined,
    },
    { id: 'ending', label: ended ? 'Relationship ended' : 'Ending the relationship' },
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
          <h1 className="break-words text-2xl font-semibold text-nw-ink">{entity.name}</h1>
          <p className="mt-1 text-sm text-nw-text-2">
            {[
              entity.entityType || (entity.kind === 'trust' ? 'Trust' : 'Company'),
              entity.registrationNumber,
              adviser && `adviser ${adviser}`,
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
            {incomplete && !ended && <DsPill tone="warn">Beneficial owners incomplete</DsPill>}
            {record.closeMonitoring && <DsPill tone="info">Close monitoring</DsPill>}
            {openAlerts > 0 && (
              <DsPill tone="bad">{plural(openAlerts, 'screening alert')} open</DsPill>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {latest && (
            <DsButton onClick={() => pages.openReport(latest.id)}>Open latest report</DsButton>
          )}
          {startButton}
        </div>
      </div>

      {ended && (
        <Notice
          kind="error"
          title={`The relationship was declined or ended${record.endedAt ? ` on ${formatDate(record.endedAt)}` : ''}.`}
        >
          {record.endedReason || 'No reason was recorded.'} No new business may be done for{' '}
          {entity.name} (FICA s21E).
        </Notice>
      )}
      {stopped && (
        <Notice
          kind="error"
          title={
            sanctionedByAlert
              ? `A sanctions match was confirmed for this ${word}, or for a person behind it, when the lists were re-screened.`
              : 'The latest report was stopped: a sanctions match was confirmed.'
          }
          action={
            reports[0] ? (
              <button
                type="button"
                className="text-sm font-semibold underline"
                onClick={() => pages.openReport(reports[0].id)}
              >
                Open {reports[0].number}
              </button>
            ) : undefined
          }
        >
          Do not start or continue the relationship, and do not tell the {word} or the person why
          (FICA s26B and s29).
        </Notice>
      )}
      {live && !frameworkLive && (
        <Notice
          kind="attention"
          title={`Reports for ${entity.kind === 'trust' ? 'trusts' : 'companies'} are not switched on in the approved RMCP.`}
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
          Its framework is still a draft. Review it under Configuration, switch it to live, and have
          the key individual approve the new version.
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
      {!ended && incomplete && section !== 'people' && (
        <Notice
          kind="attention"
          title="The beneficial ownership picture is not complete."
          action={
            <button
              type="button"
              className="text-sm font-semibold underline"
              onClick={() => setSection('people')}
            >
              See what is missing
            </button>
          }
        >
          {ownership.owners.length === 0
            ? 'No beneficial owner is identified yet.'
            : ownership.gaps[0] ||
              'A beneficial owner has neither a verified identity nor a recorded reason.'}{' '}
          A report cannot be finalised until the owners are established.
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
            <Summary
              entity={entity}
              adviser={adviser}
              record={record}
              latest={latest}
              open={open}
              framework={framework}
              outstanding={outstanding.map((r) => r.name)}
              retentionYears={retentionYears}
              onOpenReport={pages.openReport}
              onOpenRequirements={() => setSection('requirements')}
            />
          )}
          {section === 'details' && (
            <DetailsSection
              entity={entity}
              access={access}
              locked={ended}
              hasReports={reports.length > 0}
              onRemoved={pages.close}
            />
          )}
          {section === 'people' && (
            <PeopleBehindSection
              entity={entity}
              access={access}
              onOpenSubject={pages.openSubject}
            />
          )}
          {section === 'requirements' && (
            <RequirementsSection
              subject={subject}
              staff={false}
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
          {section === 'relationship' && (
            <RelationshipSection
              subject={subject}
              record={record}
              firstName={entity.name}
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
              staff={false}
              showWho
              onOpenReport={pages.openReport}
              onOpenLists={() => pages.openRmcp('lists')}
            />
          )}
          {section === 'ending' && (
            <EndRelationshipSection
              subject={subject}
              record={record}
              name={entity.name}
              retentionYears={retentionYears}
              access={access}
            />
          )}
        </div>
      </div>

      <StartReportDialog
        open={starting}
        onOpenChange={setStarting}
        pages={pages}
        preset={entityToPerson(entity)}
      />
    </div>
  );
}

function Summary({
  entity,
  adviser,
  record,
  latest,
  open,
  framework,
  outstanding,
  retentionYears,
  onOpenReport,
  onOpenRequirements,
}: {
  entity: ComplianceEntity;
  adviser: string;
  record: SubjectRecord;
  latest: RiskReport | null;
  open: RiskReport | null;
  framework: RmcpFramework | null;
  outstanding: string[];
  retentionYears: number;
  onOpenReport: (id: string) => void;
  onOpenRequirements: () => void;
}) {
  const rule = latest?.band && framework ? framework.bandRules[latest.band] : null;
  const company = entity.kind === 'company';
  return (
    <>
      <DsCard>
        <DsCardHead title="Risk rating" actions={<BandPill band={latest?.band ?? null} />} />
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
                  { label: 'Due diligence', value: rule?.dueDiligence ?? '–' },
                  {
                    label: 'Last report',
                    value: formatDate(latest.finalisedAt || latest.updatedAt),
                  },
                  {
                    label: 'Next review',
                    value: latest.nextReviewOn ? formatDate(latest.nextReviewOn) : 'Not set',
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
            </>
          ) : (
            <div>
              <p className="text-sm text-nw-ink">Not rated yet.</p>
              <DsMeta>
                {open
                  ? open.status === 'awaiting_approval'
                    ? `Report ${open.number} is waiting for approval.`
                    : `Report ${open.number} is in progress.`
                  : 'No risk report has been finalised.'}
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
        <DsCardBody className="grid gap-3">
          {outstanding.length === 0 ? (
            <p className="text-sm text-nw-text-2">
              {framework
                ? 'Everything this rating requires is on file.'
                : 'The RMCP has no requirements to check against yet.'}
            </p>
          ) : (
            <>
              <ul
                aria-label="Outstanding requirements"
                className="grid list-disc gap-1 pl-5 text-sm"
              >
                {outstanding.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
              <div>
                <DsButton size="sm" onClick={onOpenRequirements}>
                  Open the requirements
                </DsButton>
              </div>
            </>
          )}
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead title={company ? 'About this company' : 'About this trust'} />
        <DsCardBody className="grid gap-3">
          <Facts
            items={[
              {
                label: registrationLabel(entity.kind),
                value: entity.registrationNumber || 'Not recorded',
              },
              { label: company ? 'Type of entity' : 'Type of trust', value: entity.entityType },
              {
                label: company ? 'Nature of the business' : 'Purpose of the trust',
                value: entity.business || 'Not recorded',
              },
              { label: 'Adviser', value: adviser || 'Not recorded' },
              {
                label: 'Contact person',
                value:
                  [entity.contactName, entity.contactEmail, entity.contactPhone]
                    .filter(Boolean)
                    .join(' · ') || 'Not recorded',
              },
              {
                label: 'Closer monitoring',
                value: record.closeMonitoring ? 'Switched on' : 'Not switched on',
              },
              {
                label: 'Records kept until',
                value: `${retentionYears} years after the relationship ends`,
              },
            ]}
          />
          <DsMeta>
            This record is kept in Compliance only. It is not a client record, and nothing on it is
            checked against {company ? 'CIPC' : 'the Master’s Office'}.
          </DsMeta>
        </DsCardBody>
      </DsCard>
    </>
  );
}

function DetailsSection({
  entity,
  access,
  locked,
  hasReports,
  onRemoved,
}: {
  entity: ComplianceEntity;
  access: ComplianceAccess;
  locked: boolean;
  hasReports: boolean;
  onRemoved: () => void;
}) {
  const { people } = usePeople();
  const advisers = useMemo(() => people.filter((p) => p.kind === 'staff'), [people]);
  const { confirm, confirmDialog } = useConfirm();
  const stored = useMemo(() => detailsOf(entity), [entity]);
  const [details, setDetails] = useState<EntityDetails>(stored);
  const [tried, setTried] = useState(false);
  useEffect(() => setDetails(stored), [stored]);

  const save = useComplianceMutation((input: EntityDetails) => {
    const { kind: _kind, ...rest } = input;
    return complianceApi.updateEntity(entity.id, rest);
  });
  const remove = useComplianceMutation(() => complianceApi.deleteEntity(entity.id));

  const disabled = locked || !access.canEdit;
  const problems = validateEntityDetails(details);
  const dirty = JSON.stringify(details) !== JSON.stringify(stored);

  const submit = () => {
    setTried(true);
    if (problems.length) return;
    save.mutate(details, {
      onSuccess: () => {
        toast.success('Details saved');
        setTried(false);
      },
      onError: (e) => toast.error(errorText(e)),
    });
  };

  const removeEntity = async () => {
    const ok = await confirm({
      title: `Remove ${entity.name}?`,
      description:
        'Use this only for a record added by mistake. It has no risk report, so nothing else is lost.',
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    remove.mutate(undefined, {
      onSuccess: () => {
        toast.success(`${entity.name} removed`);
        onRemoved();
      },
      onError: (e) => toast.error(errorText(e)),
    });
  };

  return (
    <DsCard>
      <DsCardHead title="Details" />
      <DsCardBody className="grid gap-4">
        <EntityDetailsForm
          value={details}
          advisers={advisers}
          disabled={disabled || save.isPending}
          onChange={(patch) => setDetails((current) => ({ ...current, ...patch }))}
        />
        {tried && problems.length > 0 && (
          <p role="alert" className="text-[13px] text-red-700">
            {problems[0]}
          </p>
        )}
        <DsMeta>
          Last changed {formatDate(entity.updatedAt)} by {entity.updatedBy || 'unknown'}. A risk
          report confirms these details against the registration document.
        </DsMeta>
        {!disabled && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {hasReports ? (
              <span />
            ) : (
              <DsButton
                variant="ghost"
                disabled={remove.isPending}
                onClick={() => void removeEntity()}
              >
                Remove this record
              </DsButton>
            )}
            <DsButton variant="primary" disabled={!dirty || save.isPending} onClick={submit}>
              {save.isPending ? 'Saving…' : 'Save details'}
            </DsButton>
          </div>
        )}
      </DsCardBody>
      {confirmDialog}
    </DsCard>
  );
}
