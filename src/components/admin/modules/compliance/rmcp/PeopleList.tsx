/**
 * Everyone the firm must risk-rate: clients and staff, with the rating each
 * one holds, when it must be reviewed, and how much of the due diligence their
 * rating requires is on file.
 */
import { useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { Input } from '../../../../ui/input';
import { DataTable, type Column } from '../../../components/DataTable';
import {
  DsButton,
  DsCard,
  DsMeta,
  DsPill,
  DsSegmented,
  DsStat,
  DsStats,
  DsState,
} from '../../../layout/page';
import type { SubjectKind } from '../../../../../shared/compliance';
import { useComplianceAccess, useReports, useRmcp, useSubjectRecords } from '../hooks';
import { dueText, dueTone, formatDate } from '../format';
import type { CompliancePages } from '../pages';
import { BandPill, LoadFailed, LoadingRows } from '../parts';
import { usePeople, type Person } from '../subjects';
import { StartReportDialog } from './StartReportDialog';
import {
  buildPeopleRows,
  matchesFilter,
  matchesKind,
  type PeopleFilter,
  type PeopleKind,
  type PeopleRow,
} from './subject/peopleRows';

const KINDS: ReadonlyArray<{ value: PeopleKind; label: string }> = [
  { value: 'clients', label: 'Clients' },
  { value: 'staff', label: 'Staff' },
  { value: 'all', label: 'All' },
];

const STATS: ReadonlyArray<{ id: PeopleFilter; label: string; meta: string }> = [
  { id: 'none', label: 'Not rated', meta: 'No finalised report yet' },
  { id: 'low', label: 'Low', meta: 'Current rating' },
  { id: 'medium', label: 'Medium', meta: 'Current rating' },
  { id: 'high', label: 'High', meta: 'Current rating' },
  { id: 'overdue', label: 'Review overdue', meta: 'The rating has expired' },
  { id: 'soon', label: 'Review due in 30 days', meta: 'Start the review now' },
  { id: 'pep', label: 'Politically exposed', meta: 'Confirmed on a report' },
  { id: 'ended', label: 'Relationship ended', meta: 'Declined or ended' },
];

/** A thin bar with "3 of 7" beside it. */
function Progress({ done, required }: { done: number; required: number }) {
  if (!required) return <DsMeta>–</DsMeta>;
  const complete = done >= required;
  return (
    <span className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className="block h-1.5 w-[70px] overflow-hidden rounded-full bg-nw-paper-3"
      >
        <span
          className={complete ? 'block h-full bg-green-600' : 'block h-full bg-amber-500'}
          style={{ width: `${Math.min(100, (done / required) * 100)}%` }}
        />
      </span>
      <span className="whitespace-nowrap font-mono text-[13px]">
        {done} of {required}
      </span>
    </span>
  );
}

function Flags({ row }: { row: PeopleRow }) {
  if (!row.pep && !row.monitoring && !row.stopped && !row.ended && !row.open) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {row.ended && <DsPill tone="bad">Ended</DsPill>}
      {row.stopped && <DsPill tone="bad">Stopped</DsPill>}
      {row.pep && <DsPill tone="warn">PEP</DsPill>}
      {row.monitoring && <DsPill tone="info">Close monitoring</DsPill>}
      {row.open && (
        <DsPill tone="brand">
          {row.open.status === 'awaiting_approval' ? 'Awaiting approval' : 'Draft open'}
        </DsPill>
      )}
    </span>
  );
}

function NextReview({ row }: { row: PeopleRow }) {
  if (!row.nextReview) return <DsMeta>–</DsMeta>;
  const tone = dueTone(row.nextReview);
  return (
    <span className="flex flex-col items-start gap-0.5">
      <span className="whitespace-nowrap">{formatDate(row.nextReview)}</span>
      {tone !== 'neutral' && <DsPill tone={tone}>{dueText(row.nextReview)}</DsPill>}
    </span>
  );
}

export function PeopleList({ pages }: { pages: CompliancePages }) {
  const { people, byId, isLoading: peopleLoading, isError: peopleFailed } = usePeople();
  const reports = useReports();
  const records = useSubjectRecords();
  const rmcp = useRmcp();
  const access = useComplianceAccess();

  const [kind, setKind] = useState<PeopleKind>('clients');
  const [filter, setFilter] = useState<PeopleFilter | null>(null);
  const [query, setQuery] = useState('');
  const [starting, setStarting] = useState<Person | null>(null);

  const config = rmcp.data?.live ?? rmcp.data?.draft ?? null;
  const live = Boolean(rmcp.data?.live);

  const rows = useMemo(
    () =>
      buildPeopleRows(
        people,
        reports.data ?? [],
        records.data ?? [],
        (k: SubjectKind) => config?.frameworks[k] ?? null,
        (id: string) => (id ? (byId.get(id)?.name ?? '') : ''),
      ),
    [people, byId, reports.data, records.data, config],
  );

  const ofKind = useMemo(() => rows.filter((r) => matchesKind(r, kind)), [rows, kind]);
  const counts = useMemo(() => {
    const result = {} as Record<PeopleFilter, number>;
    for (const s of STATS) result[s.id] = 0;
    for (const row of ofKind) {
      for (const s of STATS) if (matchesFilter(row, s.id)) result[s.id] += 1;
    }
    return result;
  }, [ofKind]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ofKind.filter(
      (row) => (!filter || matchesFilter(row, filter)) && (!q || row.haystack.includes(q)),
    );
  }, [ofKind, filter, query]);

  const columns = useMemo<Column<PeopleRow>[]>(
    () => [
      {
        key: 'name',
        title: 'Person',
        sortable: true,
        render: (_v, row) => (
          <div className="min-w-0">
            <div className="break-words font-medium text-nw-ink">{row.name}</div>
            <div className="text-[13px] text-nw-text-3">{row.roleLabel}</div>
            {/* On a phone the other columns are hidden: what matters folds in here. */}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 sm:hidden">
              <BandPill band={row.band} />
              {row.nextReview && (
                <DsPill tone={dueTone(row.nextReview)}>
                  {dueTone(row.nextReview) === 'neutral'
                    ? `Review ${formatDate(row.nextReview)}`
                    : dueText(row.nextReview)}
                </DsPill>
              )}
              {row.required > 0 && (
                <DsMeta>
                  {row.done} of {row.required} on file
                </DsMeta>
              )}
            </div>
            <div className="mt-1 sm:hidden">
              <Flags row={row} />
            </div>
          </div>
        ),
      },
      {
        key: 'adviser',
        title: 'Adviser',
        sortable: true,
        hideOnMobile: true,
        render: (_v, row) => row.adviser || <DsMeta>–</DsMeta>,
      },
      {
        key: 'bandOrder',
        title: 'Rating',
        sortable: true,
        hideOnMobile: true,
        render: (_v, row) => <BandPill band={row.band} />,
      },
      {
        key: 'score',
        title: 'Score',
        sortable: true,
        hideOnMobile: true,
        render: (_v, row) =>
          row.score < 0 ? <DsMeta>–</DsMeta> : <span className="font-mono">{row.score}</span>,
      },
      {
        key: 'lastReport',
        title: 'Last report',
        sortable: true,
        hideOnMobile: true,
        render: (_v, row) =>
          row.lastReport ? (
            <span className="whitespace-nowrap">{formatDate(row.lastReport)}</span>
          ) : (
            <DsMeta>–</DsMeta>
          ),
      },
      {
        key: 'nextReview',
        title: 'Next review',
        sortable: true,
        hideOnMobile: true,
        render: (_v, row) => <NextReview row={row} />,
      },
      {
        key: 'done',
        title: 'Due diligence',
        hideOnMobile: true,
        render: (_v, row) => <Progress done={row.done} required={row.required} />,
      },
      {
        key: 'flags',
        title: 'Flags',
        hideOnMobile: true,
        render: (_v, row) => <Flags row={row} />,
      },
      {
        key: 'actions',
        title: '',
        render: (_v, row) => {
          const open = row.open;
          if (open) {
            return (
              <DsButton
                size="sm"
                variant="ghost"
                className="min-h-[44px] sm:min-h-0"
                aria-label={`Open the report in progress for ${row.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  pages.openReport(open.id);
                }}
              >
                {open.status === 'draft' ? 'Continue' : 'Open report'}
              </DsButton>
            );
          }
          if (!access.canCreate || row.ended) return null;
          return (
            <DsButton
              size="sm"
              variant="ghost"
              className="min-h-[44px] whitespace-nowrap sm:min-h-0"
              disabled={!live}
              aria-label={`Start a report for ${row.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setStarting(row.person);
              }}
              onKeyDown={(e) => e.stopPropagation()}
            >
              Start a report
            </DsButton>
          );
        },
      },
    ],
    [access.canCreate, live, pages],
  );

  if (peopleLoading || reports.isLoading || records.isLoading) {
    return <LoadingRows rows={8} label="Loading the people" />;
  }
  if (reports.isError || records.isError) {
    return (
      <LoadFailed
        what="The ratings"
        onRetry={() => {
          void reports.refetch();
          void records.refetch();
        }}
      />
    );
  }

  const filtering = filter !== null || Boolean(query.trim());
  const clear = () => {
    setFilter(null);
    setQuery('');
  };

  return (
    <div className="grid gap-5">
      <DsSegmented label="Who to show" value={kind} onChange={setKind} options={KINDS} />

      <DsStats>
        {STATS.map((s) => (
          <DsStat
            key={s.id}
            label={s.label}
            value={counts[s.id]}
            meta={s.meta}
            selected={filter === s.id}
            onClick={() => setFilter(filter === s.id ? null : s.id)}
          />
        ))}
      </DsStats>

      <DsCard>
        <div className="ds-toolbar">
          <div className="relative min-w-0 flex-1 basis-full sm:max-w-xs sm:basis-auto">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-nw-text-3"
              aria-hidden="true"
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, ID number or email"
              aria-label="Search people"
              className="pl-9"
            />
          </div>
          {filtering && (
            <DsButton size="sm" variant="ghost" onClick={clear}>
              Clear filters
            </DsButton>
          )}
          <span className="grow" />
          <DsMeta>
            {shown.length} of {ofKind.length}
          </DsMeta>
        </div>

        {peopleFailed ? (
          <DsState icon={<Users />} title="The client and staff lists could not be loaded">
            Reload the page to try again. Reports already on file are still under Reports.
          </DsState>
        ) : ofKind.length === 0 ? (
          <DsState icon={<Users />} title="No one here yet">
            {kind === 'staff'
              ? 'Staff appear here once they are added in Personnel.'
              : 'Clients appear here once they are added in Client Management.'}
          </DsState>
        ) : shown.length === 0 ? (
          <DsState
            icon={<Search />}
            title="No one matches"
            action={
              <DsButton size="sm" onClick={clear}>
                Clear filters
              </DsButton>
            }
          >
            Try a different name or filter.
          </DsState>
        ) : (
          <DataTable<PeopleRow>
            data={shown}
            columns={columns}
            searchable={false}
            exportable={false}
            bordered={false}
            pageSize={25}
            rowSizeOptions={[25, 50, 100]}
            getRowKey={(row) => `${row.kind}:${row.id}`}
            onRowClick={(row) => pages.openSubject({ kind: row.kind, id: row.id })}
          />
        )}
      </DsCard>

      {!live && rmcp.data && access.canCreate && (
        <p className="text-sm text-nw-text-2">
          Reports can start once the RMCP has been approved.{' '}
          <button
            type="button"
            className="font-semibold text-nw-violet underline underline-offset-2"
            onClick={() => pages.openRmcp('config')}
          >
            Open the configuration
          </button>
        </p>
      )}

      <StartReportDialog
        open={starting !== null}
        onOpenChange={(open) => {
          if (!open) setStarting(null);
        }}
        pages={pages}
        preset={starting ?? undefined}
      />
    </div>
  );
}
