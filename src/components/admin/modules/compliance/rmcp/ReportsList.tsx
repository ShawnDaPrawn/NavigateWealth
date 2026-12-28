/**
 * RMCP → Reports: every risk report, newest first. The figures at the top
 * filter the list; a draft opens in the wizard and a finished report opens as
 * the record.
 */
import { useMemo, useState } from 'react';
import { FileText, MoreHorizontal, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../../../auth/AuthContext';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { Input } from '../../../../ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import { cn } from '../../../../ui/utils';
import {
  DsButton,
  DsCard,
  DsChipSelect,
  DsMeta,
  DsStat,
  DsStats,
  DsState,
  useConfirm,
} from '../../../layout/page';
import {
  REPORT_STATUS_LABELS,
  RISK_BANDS,
  RISK_BAND_LABELS,
  type ReportStatus,
  type RiskReport,
} from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import { formatDate, plural } from '../format';
import { useComplianceAccess, useComplianceMutation, useReports, useRmcp } from '../hooks';
import type { CompliancePages } from '../pages';
import { BandPill, LoadFailed, LoadingRows, StatusPill } from '../parts';
import { usePeople } from '../subjects';
import { KIND_LABELS, shownRating, stepText, type ShownRating } from './reportHelpers';
import { StartReportDialog } from './StartReportDialog';
import { matchesTyped } from '../../../../../shared/utils/matchesTyped';

type StatusFilter = 'all' | ReportStatus;

const STATUS_STATS: ReadonlyArray<{ id: StatusFilter; label: string; meta: string }> = [
  { id: 'all', label: 'All reports', meta: 'Every report on record' },
  { id: 'draft', label: REPORT_STATUS_LABELS.draft, meta: 'Drafts not yet finalised' },
  {
    id: 'awaiting_approval',
    label: REPORT_STATUS_LABELS.awaiting_approval,
    meta: 'Waiting for the key individual',
  },
  { id: 'finalised', label: REPORT_STATUS_LABELS.finalised, meta: 'Signed off and on record' },
  { id: 'stopped', label: REPORT_STATUS_LABELS.stopped, meta: 'Confirmed sanctions match' },
];

const KIND_OPTIONS = [
  { value: 'individual', label: 'Individual' },
  { value: 'staff', label: 'Staff' },
  { value: 'company', label: 'Company' },
  { value: 'trust', label: 'Trust' },
];

const RATING_OPTIONS = [
  ...RISK_BANDS.map((band) => ({ value: band as string, label: RISK_BAND_LABELS[band] })),
  { value: 'none', label: 'Not rated yet' },
];

interface Row {
  report: RiskReport;
  rating: ShownRating;
  /** "Client" or the staff member's job title. */
  role: string;
}

export function ReportsList({ pages }: { pages: CompliancePages }) {
  const reports = useReports();
  const rmcp = useRmcp();
  const { byId } = usePeople();
  const access = useComplianceAccess();
  const { user } = useAuth();
  const { confirm, confirmDialog } = useConfirm();
  const remove = useComplianceMutation(complianceApi.deleteReport);

  const [status, setStatus] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [rating, setRating] = useState('all');
  const [mine, setMine] = useState(false);
  const [starting, setStarting] = useState(false);

  const live = rmcp.data?.live ?? null;
  const all = useMemo(() => reports.data ?? [], [reports.data]);

  const rows = useMemo<Row[]>(
    () =>
      all.map((report) => ({
        report,
        rating: shownRating(report, live),
        role:
          report.subjectKind === 'staff'
            ? byId.get(report.subjectId)?.roleLabel || KIND_LABELS.staff
            : KIND_LABELS[report.subjectKind],
      })),
    [all, live, byId],
  );

  const shown = useMemo(() => {
    return rows.filter(
      ({ report, rating: r }) =>
        (status === 'all' || report.status === status) &&
        (kind === 'all' || report.subjectKind === kind) &&
        (rating === 'all' || (r.band ?? 'none') === rating) &&
        (!mine || (Boolean(user?.id) && report.createdBy === user?.id)) &&
        matchesTyped(query, [report.subjectName, report.number]),
    );
  }, [rows, status, kind, rating, mine, query, user?.id]);

  if (reports.isLoading) return <LoadingRows rows={6} label="Loading the reports" />;
  if (reports.isError || !reports.data) {
    return <LoadFailed what="The reports" onRetry={() => void reports.refetch()} />;
  }

  const count = (id: StatusFilter) =>
    id === 'all' ? all.length : all.filter((r) => r.status === id).length;
  const filtering =
    status !== 'all' || kind !== 'all' || rating !== 'all' || mine || Boolean(query.trim());
  const clear = () => {
    setStatus('all');
    setKind('all');
    setRating('all');
    setMine(false);
    setQuery('');
  };

  const deleteDraft = async (report: RiskReport) => {
    const ok = await confirm({
      title: `Delete draft ${report.number}?`,
      description: `The answers and checks recorded so far for ${report.subjectName} are removed. This cannot be undone.`,
      confirmLabel: 'Delete draft',
      destructive: true,
    });
    if (!ok) return;
    remove.mutate(report.id, {
      onSuccess: () => toast.success(`Draft ${report.number} deleted`),
      onError: (e) => toast.error(errorText(e)),
    });
  };

  const startButton = access.canCreate && (
    <DsButton
      variant="primary"
      disabled={!live || rmcp.isLoading}
      onClick={() => setStarting(true)}
      aria-describedby={live ? undefined : 'reports-no-rmcp'}
    >
      <Plus className="size-4" aria-hidden="true" />
      Start a report
    </DsButton>
  );

  return (
    <div className="grid gap-5">
      <DsStats>
        {STATUS_STATS.map((s) => (
          <DsStat
            key={s.id}
            label={s.label}
            value={count(s.id)}
            meta={s.meta}
            selected={status === s.id}
            onClick={() => setStatus(status === s.id ? 'all' : s.id)}
          />
        ))}
      </DsStats>

      {access.canCreate && rmcp.data && !live && (
        <p id="reports-no-rmcp" className="text-sm text-nw-text-2">
          A report is scored with the firm&rsquo;s approved RMCP, and no version has been approved
          yet.{' '}
          <button
            type="button"
            className="font-semibold text-nw-violet underline underline-offset-2"
            onClick={() => pages.openRmcp('config')}
          >
            Open the configuration
          </button>
        </p>
      )}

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
              placeholder="Search name or report number"
              aria-label="Search reports"
              className="pl-9"
            />
          </div>
          <DsChipSelect
            label="Account type"
            value={kind}
            options={KIND_OPTIONS}
            onChange={setKind}
            anyLabel="Any account type"
          />
          <DsChipSelect
            label="Rating"
            value={rating}
            options={RATING_OPTIONS}
            onChange={setRating}
            anyLabel="Any rating"
          />
          <button
            type="button"
            aria-pressed={mine}
            className={cn('ds-chip', mine && 'on')}
            onClick={() => setMine((v) => !v)}
          >
            Started by me
          </button>
          {filtering && (
            <DsButton size="sm" variant="ghost" onClick={clear}>
              Clear filters
            </DsButton>
          )}
          <span className="grow" />
          <DsMeta>{plural(shown.length, 'report')}</DsMeta>
          {startButton}
        </div>

        {all.length === 0 ? (
          <DsState
            icon={<FileText />}
            title="No risk reports yet"
            action={live ? startButton : undefined}
          >
            A risk report rates one client or staff member under the RMCP: the risk questions, an
            identity check, screening and sign-off.
          </DsState>
        ) : shown.length === 0 ? (
          <DsState
            icon={<Search />}
            title="No reports match"
            action={
              <DsButton size="sm" onClick={clear}>
                Clear filters
              </DsButton>
            }
          >
            Try a different name or clear the filters.
          </DsState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="hidden sm:table-cell">Report</TableHead>
                <TableHead className="hidden sm:table-cell">Status</TableHead>
                <TableHead className="hidden sm:table-cell">Rating</TableHead>
                <TableHead className="hidden text-right md:table-cell">Score</TableHead>
                <TableHead className="hidden lg:table-cell">Last updated</TableHead>
                <TableHead className="hidden lg:table-cell">Next review</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((row) => (
                <ReportRow
                  key={row.report.id}
                  row={row}
                  onOpen={() => pages.openReport(row.report.id)}
                  onDelete={
                    access.canDelete && row.report.status === 'draft'
                      ? () => void deleteDraft(row.report)
                      : undefined
                  }
                />
              ))}
            </TableBody>
          </Table>
        )}
        {shown.length > 0 && (
          <div className="border-t border-nw-line-soft px-4 py-2.5">
            <DsMeta>
              Showing {shown.length} of {all.length}
            </DsMeta>
          </div>
        )}
      </DsCard>

      {starting && <StartReportDialog open onOpenChange={setStarting} pages={pages} />}
      {confirmDialog}
    </div>
  );
}

function RatingCell({ rating }: { rating: ShownRating }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <BandPill band={rating.band} />
      {rating.provisional && rating.band && <DsMeta>Provisional</DsMeta>}
    </span>
  );
}

function ReportRow({
  row,
  onOpen,
  onDelete,
}: {
  row: Row;
  onOpen: () => void;
  onDelete?: () => void;
}) {
  const { report, rating, role } = row;
  const draft = report.status === 'draft';
  const openLabel = draft ? 'Continue' : 'Open';
  return (
    <TableRow className="cursor-pointer align-top" onClick={onOpen}>
      <TableCell className="whitespace-normal">
        <button
          type="button"
          className="block min-h-[44px] text-left sm:min-h-0"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          <span className="block font-semibold text-nw-ink">{report.subjectName}</span>
          <span className="block text-[13px] text-nw-text-3">{role}</span>
        </button>
        {/* On a phone the other columns fold under the name. */}
        <div className="mt-1.5 grid gap-1.5 text-[13px] text-nw-text-3 sm:hidden">
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusPill status={report.status} />
            <RatingCell rating={rating} />
          </span>
          <span>
            <span className="font-mono text-nw-text-2">{report.number}</span>
            {report.reason ? ' · ' + report.reason : ''}
          </span>
          {draft && <span>{stepText(report.step, report.subjectKind)}</span>}
          <span>
            Updated {formatDate(report.updatedAt)}
            {rating.score != null ? ` · Score ${rating.score}` : ''}
            {report.nextReviewOn ? ` · Next review ${formatDate(report.nextReviewOn)}` : ''}
          </span>
        </div>
      </TableCell>
      <TableCell className="hidden whitespace-normal sm:table-cell">
        <span className="block font-mono text-[13px] text-nw-ink">{report.number}</span>
        <span className="block text-[13px] text-nw-text-3">
          {report.reason || 'No reason given'}
        </span>
      </TableCell>
      <TableCell className="hidden whitespace-normal sm:table-cell">
        <StatusPill status={report.status} />
        {draft && (
          <span className="mt-1 block text-[13px] text-nw-text-3">
            {stepText(report.step, report.subjectKind)}
          </span>
        )}
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        <RatingCell rating={rating} />
      </TableCell>
      <TableCell className="hidden text-right tabular-nums md:table-cell">
        {rating.score ?? '–'}
      </TableCell>
      <TableCell className="hidden whitespace-normal lg:table-cell">
        <span className="block">{formatDate(report.updatedAt)}</span>
        <span className="block text-[13px] text-nw-text-3">
          Started by {report.createdByName || 'someone'}
        </span>
      </TableCell>
      <TableCell className="hidden lg:table-cell">{formatDate(report.nextReviewOn)}</TableCell>
      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Actions for ${report.number}`}
              className="inline-grid size-11 place-items-center rounded-md text-nw-text-2 hover:bg-nw-paper-2 hover:text-nw-ink sm:size-8"
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onOpen}>{openLabel}</DropdownMenuItem>
            {onDelete && (
              <DropdownMenuItem className="text-red-700" onSelect={onDelete}>
                <Trash2 aria-hidden="true" />
                Delete draft
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
}
