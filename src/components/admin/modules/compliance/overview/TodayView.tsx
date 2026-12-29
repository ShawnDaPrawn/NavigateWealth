/** Overview → Today: the state of the programme and what to do next. */
import { useState } from 'react';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsCount,
  DsMeta,
  DsPill,
  DsStat,
  DsStats,
  DsState,
} from '../../../layout/page';
import {
  sentBack,
  type ComplianceOverview,
  type RiskReport,
} from '../../../../../shared/compliance';
import { useComplianceAccess, useLists, useOverview, useReports } from '../hooks';
import type { CompliancePages } from '../pages';
import { dueText, dueTone, formatDate, plural, today } from '../format';
import { LoadFailed, LoadingRows } from '../parts';
import { ConcernDialog } from '../registers/ConcernDialog';
import { NightlyStatusCard } from '../rmcp/lists/NightlyRun';
import { draftStanding } from '../rmcp/reportHelpers';
import { buildAttention, type AttentionItem, type AttentionTarget } from './attention';

/** The same in the middle of a line. */
const standing = (report: RiskReport) => {
  const words = draftStanding(report);
  return words[0].toLowerCase() + words.slice(1);
};

const DOT: Record<AttentionItem['tone'], string> = {
  bad: 'bg-red-600',
  warn: 'bg-amber-500',
  neutral: 'bg-nw-line-heavy',
};

export function TodayView({ pages }: { pages: CompliancePages }) {
  const overview = useOverview();
  const reports = useReports();
  const lists = useLists();
  const access = useComplianceAccess();
  const [concern, setConcern] = useState(false);

  if (overview.isLoading) {
    return (
      <DsCard>
        <LoadingRows rows={6} label="Loading the overview" />
      </DsCard>
    );
  }
  if (overview.isError || !overview.data) {
    return (
      <DsCard>
        <LoadFailed what="The overview" onRetry={() => void overview.refetch()} />
      </DsCard>
    );
  }

  const ov = overview.data;
  const open = (target: AttentionTarget) => {
    switch (target.kind) {
      case 'report':
        return pages.openReport(target.id);
      case 'reports':
        return pages.openRmcp('reports');
      case 'lists':
        return pages.openRmcp('lists');
      case 'list':
        return pages.openList(target.id);
      case 'register':
        return pages.openRegister(target.id);
      case 'registers':
        return pages.openTab('registers');
      case 'obligations':
        return pages.openOverview('obligations');
      case 'config':
        return pages.openRmcp('config');
    }
  };

  const attention = buildAttention({
    overview: ov,
    reports: reports.data,
    lists: lists.data?.lists,
    alerts: lists.data?.alerts,
    today: today(),
  });
  const rated = ov.ratings.low + ov.ratings.medium + ov.ratings.high;
  const registerCount = ov.registerAttention.reduce((sum, r) => sum + r.count, 0);
  // What came back from the approver stands first.
  const drafts = (reports.data ?? [])
    .filter((r) => r.status === 'draft')
    .sort((a, b) => Number(Boolean(sentBack(b))) - Number(Boolean(sentBack(a))));

  return (
    <>
      <DsStats>
        <DsStat
          label="Clients with a current rating"
          value={rated}
          meta={
            (ov.ratings.entities
              ? `Includes ${plural(ov.ratings.entities, 'company or trust', 'companies and trusts')} · `
              : '') +
            plural(ov.ratings.staff, 'staff member') +
            ' screened'
          }
          onClick={() => pages.openRmcp('people')}
        />
        <DsStat
          label="Reviews due in 30 days"
          value={ov.reports.dueSoon}
          meta={ov.reports.overdue ? `${ov.reports.overdue} overdue` : 'None overdue'}
          onClick={() => pages.openRmcp('reports')}
        />
        <DsStat
          label="Screening alerts"
          value={ov.openAlerts}
          meta={ov.openAlerts ? 'Waiting for a decision' : 'Nothing waiting'}
          onClick={() => pages.openRmcp('lists')}
        />
        <DsStat
          label="Register entries to check"
          value={registerCount}
          meta={
            ov.registerAttention.length
              ? 'Across ' + plural(ov.registerAttention.length, 'register')
              : 'All registers in order'
          }
          onClick={() => pages.openTab('registers')}
        />
      </DsStats>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <RmcpStatus rmcp={ov.rmcp} onOpen={() => pages.openRmcp('config')} />

          <DsCard aria-label="Needs attention">
            <DsCardHead
              title="Needs attention"
              actions={attention.length ? <DsCount attention>{attention.length}</DsCount> : null}
            />
            {attention.length === 0 ? (
              <DsState
                icon={<CheckCircle2 className="size-5 text-green-700" />}
                title="Nothing needs attention"
              >
                No reports are waiting, every list is current and no register entry is open.
              </DsState>
            ) : (
              <ul>
                {attention.map((item) => (
                  <li key={item.id} className="ds-todo-row">
                    <span
                      className={`size-2 shrink-0 rounded-full ${DOT[item.tone]}`}
                      aria-hidden="true"
                    />
                    <div className="grow">
                      <b className="text-sm text-nw-ink">{item.title}</b>
                      <DsMeta className="block break-words">{item.detail}</DsMeta>
                    </div>
                    <DsButton size="sm" className="max-sm:hidden" onClick={() => open(item.target)}>
                      {item.action}
                    </DsButton>
                    <button
                      type="button"
                      aria-label={`${item.action}: ${item.title}`}
                      onClick={() => open(item.target)}
                      className="flex size-11 shrink-0 items-center justify-center rounded text-nw-text-2 sm:hidden"
                    >
                      <ChevronRight className="size-5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </DsCard>

          <DsCard aria-label="Reports in progress">
            <DsCardHead
              as="h3"
              title="Reports in progress"
              actions={
                <DsButton size="sm" variant="ghost" onClick={() => pages.openRmcp('reports')}>
                  All reports
                </DsButton>
              }
            />
            {reports.isLoading ? (
              <LoadingRows rows={2} label="Loading reports" />
            ) : reports.isError ? (
              <LoadFailed what="Reports" onRetry={() => void reports.refetch()} />
            ) : drafts.length === 0 ? (
              <DsCardBody>
                <DsMeta>No report is half done.</DsMeta>
              </DsCardBody>
            ) : (
              <ul>
                {drafts.slice(0, 6).map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => pages.openReport(r.id)}
                      className="ds-todo-row min-h-[44px] w-full text-left"
                    >
                      <span className="grow">
                        <b className="text-sm text-nw-ink">{r.subjectName}</b>
                        <DsMeta className="block">
                          {r.number} · {standing(r)}
                        </DsMeta>
                      </span>
                      <DsMeta className="max-sm:hidden">Started {formatDate(r.createdAt)}</DsMeta>
                      <ChevronRight className="size-4 shrink-0 text-nw-text-3" aria-hidden="true" />
                    </button>
                  </li>
                ))}
                {drafts.length > 6 && (
                  <li className="ds-todo-row">
                    <DsMeta>And {drafts.length - 6} more.</DsMeta>
                  </li>
                )}
              </ul>
            )}
          </DsCard>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <DsCard aria-label="Quick actions">
            <DsCardHead as="h3" title="Quick actions" />
            <DsCardBody className="flex flex-col gap-2">
              {access.canCreate && (
                <DsButton
                  variant="primary"
                  className="max-sm:min-h-[44px]"
                  onClick={() => pages.openRmcp('reports')}
                >
                  Start a risk report
                </DsButton>
              )}
              <DsButton className="max-sm:min-h-[44px]" onClick={() => setConcern(true)}>
                Raise a concern
              </DsButton>
              {access.canCreate && (
                <DsButton
                  className="max-sm:min-h-[44px]"
                  onClick={() => pages.openTab('registers')}
                >
                  Add a register entry
                </DsButton>
              )}
            </DsCardBody>
          </DsCard>

          <RatingsCard ratings={ov.ratings} />

          <DsCard aria-label="Screening lists">
            <DsCardHead
              as="h3"
              title="Screening lists"
              actions={
                <DsButton size="sm" variant="ghost" onClick={() => pages.openRmcp('lists')}>
                  Manage
                </DsButton>
              }
            />
            {ov.lists.length === 0 ? (
              <DsCardBody>
                <DsMeta>No screening lists yet.</DsMeta>
              </DsCardBody>
            ) : (
              <ul>
                {ov.lists.map((l) => (
                  <li key={l.id} className="ds-todo-row">
                    <div className="grow">
                      <b className="text-sm text-nw-ink">{l.name}</b>
                      <DsMeta className="block">
                        {l.versionDate ? `Updated ${formatDate(l.versionDate)}` : 'Never uploaded'}
                      </DsMeta>
                    </div>
                    {l.stale ? (
                      <DsPill tone={l.versionDate ? 'warn' : 'bad'}>
                        {l.versionDate ? 'Out of date' : 'Missing'}
                      </DsPill>
                    ) : l.versionDate ? (
                      <DsPill tone="ok">Current</DsPill>
                    ) : (
                      <DsPill>Optional</DsPill>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </DsCard>

          <NightlyStatusCard onOpen={() => pages.openRmcp('automation')} />

          <DsCard aria-label="Coming up">
            <DsCardHead
              as="h3"
              title="Coming up"
              actions={
                <DsButton
                  size="sm"
                  variant="ghost"
                  onClick={() => pages.openOverview('obligations')}
                >
                  All obligations
                </DsButton>
              }
            />
            {ov.obligations.upcoming.length === 0 ? (
              <DsCardBody>
                <DsMeta>No obligation has a date set. Add next due dates under Obligations.</DsMeta>
              </DsCardBody>
            ) : (
              <ul>
                {ov.obligations.upcoming.map((o) => (
                  <li key={o.id} className="ds-todo-row">
                    <div className="grow">
                      <b className="text-sm text-nw-ink">{o.name}</b>
                      <DsMeta className="block">
                        {o.regulator} · {formatDate(o.nextDue)}
                        {o.owner ? ` · ${o.owner}` : ''}
                      </DsMeta>
                    </div>
                    <DsPill tone={dueTone(o.nextDue)}>{dueText(o.nextDue)}</DsPill>
                  </li>
                ))}
              </ul>
            )}
          </DsCard>
        </div>
      </div>

      {concern && <ConcernDialog onClose={() => setConcern(false)} />}
    </>
  );
}

function RmcpStatus({ rmcp, onOpen }: { rmcp: ComplianceOverview['rmcp']; onOpen: () => void }) {
  const live = Boolean(rmcp.liveVersion);
  return (
    <DsCard aria-label="RMCP status">
      <DsCardBody className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold text-nw-ink">
              Risk Management and Compliance Programme
            </h2>
            {live ? (
              <DsPill tone="ok">Approved</DsPill>
            ) : (
              <DsPill tone="bad">Not approved yet</DsPill>
            )}
            {rmcp.hasDraft && live && <DsPill tone="warn">Draft waiting</DsPill>}
          </div>
          <p className="mt-1 text-sm text-nw-text-2">
            {live
              ? `Version ${rmcp.liveVersion} is in force, approved ${formatDate(rmcp.approvedAt)}.`
              : 'The programme has not been approved yet. Review the draft and approve it so reports can be finalised.'}
            {rmcp.hasDraft && live
              ? ' A changed draft is waiting for approval. Reports keep using the approved version until then.'
              : ''}
          </p>
        </div>
        <DsButton
          variant={live ? 'default' : 'primary'}
          className="max-sm:min-h-[44px]"
          onClick={onOpen}
        >
          {live
            ? rmcp.hasDraft
              ? 'Review the draft'
              : 'Open configuration'
            : 'Review and approve'}
        </DsButton>
      </DsCardBody>
    </DsCard>
  );
}

function RatingsCard({ ratings }: { ratings: ComplianceOverview['ratings'] }) {
  const rows = [
    { label: 'Low', count: ratings.low, bar: 'bg-green-600' },
    { label: 'Medium', count: ratings.medium, bar: 'bg-amber-500' },
    { label: 'High', count: ratings.high, bar: 'bg-red-600' },
  ];
  const total = ratings.low + ratings.medium + ratings.high;
  return (
    <DsCard aria-label="Client risk ratings">
      <DsCardHead as="h3" title="Client risk ratings" actions={<DsMeta>{total} rated</DsMeta>} />
      <DsCardBody className="flex flex-col gap-3">
        {total === 0 ? (
          <DsMeta>No client has a finalised risk report yet.</DsMeta>
        ) : (
          <div
            role="img"
            aria-label={`${ratings.low} low, ${ratings.medium} medium, ${ratings.high} high`}
            className="flex h-2.5 overflow-hidden rounded-full bg-nw-paper-3"
          >
            {rows.map((r) =>
              r.count ? <i key={r.label} className={r.bar} style={{ flex: r.count }} /> : null,
            )}
          </div>
        )}
        <dl className="grid gap-2">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center gap-2.5 text-sm">
              <span className={`size-2 rounded-full ${r.bar}`} aria-hidden="true" />
              <dt className="w-20 font-semibold text-nw-ink">{r.label}</dt>
              <dd className="w-10 tabular-nums text-nw-ink">{r.count}</dd>
              <dd className="text-[13px] text-nw-text-3">
                {total ? `${Math.round((r.count / total) * 100)}%` : ''}
              </dd>
            </div>
          ))}
        </dl>
        <p className="border-t border-nw-line-soft pt-3 text-[13px] text-nw-text-3">
          {ratings.entities
            ? `Includes ${plural(ratings.entities, 'company or trust', 'companies and trusts')}. `
            : ''}
          {plural(ratings.staff, 'staff member')} screened under FIC Directive 8.
        </p>
      </DsCardBody>
    </DsCard>
  );
}
