/** The read-only parts of a person's compliance record: reports, screening and declarations. */
import { Link } from 'react-router';
import { ExternalLink, FileText } from 'lucide-react';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  DsPill,
  DsState,
} from '../../../../layout/page';
import {
  LIST_TYPE_LABELS,
  type RiskReport,
  type ScreeningAlert,
} from '../../../../../../shared/compliance';
import { formatDate, formatDateTime, plural } from '../../format';
import { BandPill, StatusPill } from '../../parts';

export function ReportsSection({
  reports,
  onOpen,
  action,
}: {
  /** Newest first. */
  reports: RiskReport[];
  onOpen: (id: string) => void;
  action?: React.ReactNode;
}) {
  return (
    <DsCard>
      <DsCardHead title="Reports" actions={<DsMeta>{plural(reports.length, 'report')}</DsMeta>} />
      {reports.length === 0 ? (
        <DsState icon={<FileText />} title="No risk reports yet" action={action}>
          A risk report rates this person under the RMCP. The first one sets their rating and their
          review date.
        </DsState>
      ) : (
        reports.map((report) => (
          <button
            key={report.id}
            type="button"
            className="ds-todo-row w-full flex-wrap text-left"
            aria-label={`Open report ${report.number}`}
            onClick={() => onOpen(report.id)}
          >
            <div className="grow">
              <b className="font-mono">{report.number}</b>
              <DsMeta className="block">
                {formatDate(report.finalisedAt || report.updatedAt || report.createdAt)}
                {report.reason ? ` · ${report.reason}` : ''}
                {report.score != null ? ` · score ${report.score}` : ''}
              </DsMeta>
            </div>
            <StatusPill status={report.status} />
            {report.status !== 'draft' && report.status !== 'stopped' && (
              <BandPill band={report.band} />
            )}
          </button>
        ))
      )}
    </DsCard>
  );
}

const ALERT_LABEL: Record<ScreeningAlert['status'], string> = {
  open: 'Needs a decision',
  cleared: 'Ruled out',
  confirmed: 'Match confirmed',
};

export function ScreeningSection({
  screened,
  alerts,
  staff,
  showWho = false,
  onOpenReport,
  onOpenLists,
}: {
  /** The newest report that ran screening, if any. */
  screened: RiskReport | null;
  alerts: ScreeningAlert[];
  staff: boolean;
  /** A company or trust: say whether each result is about the entity or a person behind it. */
  showWho?: boolean;
  onOpenReport: (id: string) => void;
  onOpenLists: () => void;
}) {
  const run = screened?.screening ?? null;
  const open = alerts.filter((a) => a.status === 'open');
  const decided = alerts.filter((a) => a.status !== 'open');
  return (
    <>
      <DsCard>
        <DsCardHead
          title="Alerts since the last report"
          actions={
            open.length ? (
              <DsPill tone="bad">{open.length} open</DsPill>
            ) : (
              <DsPill tone="ok">None open</DsPill>
            )
          }
        />
        {alerts.length === 0 ? (
          <DsCardBody>
            <p className="text-sm text-nw-text-2">
              No alerts. An alert is raised when a screening list changes and a new entry looks like
              {showWho ? ' this entity or a person behind it.' : ' this person.'}
            </p>
          </DsCardBody>
        ) : (
          <>
            {[...open, ...decided].map((alert) => (
              <div key={alert.id} className="ds-todo-row flex-wrap">
                <div className="grow">
                  <b>{alert.entryName}</b>
                  {showWho && (
                    <DsMeta className="block break-words">About {alert.subjectName}</DsMeta>
                  )}
                  <DsMeta className="block break-words">
                    {alert.listName} · {Math.round(alert.score)}% similar · raised{' '}
                    {formatDate(alert.createdAt)}
                    {alert.details ? ` · ${alert.details}` : ''}
                  </DsMeta>
                  {alert.status !== 'open' && (
                    <DsMeta className="block break-words">
                      {alert.decidedBy || 'Someone'} decided on {formatDate(alert.updatedAt)}
                      {alert.reason ? `: ${alert.reason}` : ''}
                    </DsMeta>
                  )}
                </div>
                <DsPill
                  tone={
                    alert.status === 'open' ? 'bad' : alert.status === 'cleared' ? 'ok' : 'warn'
                  }
                >
                  {ALERT_LABEL[alert.status]}
                </DsPill>
              </div>
            ))}
            {open.length > 0 && (
              <DsCardBody>
                <DsButton size="sm" onClick={onOpenLists}>
                  Decide in Screening lists
                </DsButton>
              </DsCardBody>
            )}
          </>
        )}
      </DsCard>

      <DsCard>
        <DsCardHead
          title="Latest screening"
          actions={
            screened && (
              <DsButton size="sm" variant="ghost" onClick={() => onOpenReport(screened.id)}>
                Open {screened.number}
              </DsButton>
            )
          }
        />
        {!run || !screened ? (
          <DsCardBody>
            <p className="text-sm text-nw-text-2">
              Not screened yet. Screening against the sanctions and politically exposed persons
              lists runs as part of the first risk report
              {staff ? ', as FIC Directive 8 requires for staff.' : '.'}
            </p>
          </DsCardBody>
        ) : (
          <>
            <DsCardBody>
              <DsMeta>
                Screened on {formatDateTime(run.ranAt)} by {run.ranBy || 'unknown'} against{' '}
                {plural(run.lists.length, 'list')}, on report {screened.number}.
                {run.screened?.length
                  ? ` Screened: ${run.screened.map((p) => p.name).join(', ')}.`
                  : ''}
              </DsMeta>
            </DsCardBody>
            {run.lists.map((list) => {
              const hits = run.hits.filter((h) => h.listId === list.listId);
              const confirmed = hits.some((h) => h.decision === 'confirmed');
              const waiting = hits.some((h) => h.decision === 'open');
              return (
                <div key={list.listId} className="ds-todo-row flex-wrap">
                  <div className="grow">
                    <b>{list.name}</b>
                    <DsMeta className="block">
                      {LIST_TYPE_LABELS[list.type]} · version of {formatDate(list.versionDate)} ·{' '}
                      {plural(list.entries, 'entry', 'entries')}
                    </DsMeta>
                  </div>
                  <DsPill tone={confirmed ? 'bad' : waiting ? 'warn' : 'ok'}>
                    {confirmed
                      ? 'Match confirmed'
                      : waiting
                        ? 'Waiting for a decision'
                        : hits.length
                          ? 'Possible match ruled out'
                          : 'No match'}
                  </DsPill>
                </div>
              );
            })}
            {run.hits.map((hit) => (
              <div key={hit.id} className="ds-todo-row">
                <div className="grow">
                  <b>
                    {hit.decision === 'confirmed'
                      ? 'Confirmed'
                      : hit.decision === 'cleared'
                        ? 'Ruled out'
                        : 'Undecided'}
                    : {hit.entryName}
                  </b>
                  <DsMeta className="block break-words">
                    {hit.concerns ? `About ${hit.concerns.name} (${hit.concerns.role}) · ` : ''}
                    {Math.round(hit.score)}% similar
                    {hit.reason ? ` · ${hit.reason}` : ''}
                    {hit.decidedBy ? ` · ${hit.decidedBy}, ${formatDate(hit.decidedAt)}` : ''}
                  </DsMeta>
                </div>
              </div>
            ))}
          </>
        )}
      </DsCard>
    </>
  );
}

/** What the client said about themselves is kept on their own profile: link to it. */
export function DeclarationsSection({
  firstName,
  href,
}: {
  firstName: string;
  href: string | null;
}) {
  return (
    <DsCard>
      <DsCardHead title="What the client has declared" />
      <DsCardBody className="grid gap-3">
        <p className="text-sm text-nw-text-2">
          {firstName} declares these on their own profile: whether they are politically exposed or
          related to someone who is, their source of funds and source of wealth, where they are tax
          resident, whether they are a US person, and their consents.
        </p>
        <p className="text-[13px] text-nw-text-3">
          The declarations are kept in one place, on the client record, so they are not copied here.
          A risk report shows them above the risk questions, and the adviser confirms each one.
        </p>
        {href ? (
          <div>
            <Link to={href} className="ds-btn">
              <ExternalLink className="size-4" aria-hidden="true" />
              Open the declarations on the client record
            </Link>
          </div>
        ) : (
          <p className="text-[13px] text-nw-text-3">
            This person is no longer in the client list, so there is no profile to open.
          </p>
        )}
      </DsCardBody>
    </DsCard>
  );
}
