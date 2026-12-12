/**
 * Audit trail — a page of its own under the dashboard (design DB 2).
 *
 * What staff, connected agents and scheduled jobs did across the admin: who,
 * when and what. Search and the person, category, severity and period filters
 * are all in the address and all run on the server, over the whole log. Export
 * CSV exports everything the filters match, not just the page on screen.
 * Entries are append-only in the database.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Package,
  RefreshCw,
  Send,
  Server,
  Settings,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import { DsCard, DsPill, DsState, ErrorState, PageHeader } from '../../../layout/page';
import { BackLink, ClearFiltersButton, FilterChip } from '../../../layout/page/FilterControls';
import { formatNumber } from '@/shared/formatting/format';
import { adminAuditApi } from '../api';
import type {
  AdminAuditEntry,
  AuditActionCategory,
  AuditLogFilters,
  AuditSeverity,
} from '../types';
import {
  actorLabel,
  actorLines,
  auditEntriesToCsv,
  AUDIT_CATEGORIES,
  AUDIT_PERIODS,
  AUDIT_SEVERITIES,
  CATEGORY_LABEL,
  categoryLabel,
  formatAuditDate,
  formatAuditDateTime,
  formatAuditTime,
  humanise,
  PERIOD_LABEL,
  periodRange,
  SEVERITY_LABEL,
  SEVERITY_TONE,
  shortId,
  type AuditPeriod,
} from './auditTrail';
import { AuditEntryDialog } from './AuditEntryDialog';
import { useAuditFilters } from './useAuditFilters';
import { useAuditActors, useAuditTrailPage } from './useAuditTrail';

/** Entries per page. */
export const AUDIT_PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 300;

/** Category → icon (config-driven, §5.3). */
const CATEGORY_ICON: Record<AuditActionCategory, React.ElementType> = {
  activity: Activity,
  client_lifecycle: Users,
  kv_cleanup: Trash2,
  configuration: Settings,
  bulk_operation: Package,
  security: Shield,
  permissions: Shield,
  communication: Send,
  compliance: Shield,
  system: Server,
};

function downloadCsv(csv: string, filename: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

interface AuditTrailPageProps {
  /** Back to the dashboard. */
  onBack: () => void;
}

export function AuditTrailPage({ onBack }: AuditTrailPageProps) {
  const { filters, update, clear, hasActiveFilters } = useAuditFilters();
  const [openEntry, setOpenEntry] = useState<AdminAuditEntry | null>(null);
  const [exporting, setExporting] = useState(false);

  // The search box is typed into freely; the address (and the request) follow
  // once typing pauses.
  const [searchText, setSearchText] = useState(filters.search);
  useEffect(() => {
    setSearchText(filters.search);
  }, [filters.search]);
  useEffect(() => {
    if (searchText === filters.search) return;
    const timer = setTimeout(() => update({ search: searchText }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText, filters.search, update]);

  /** The filters as the server takes them, without paging. */
  const matching = useMemo<Omit<AuditLogFilters, 'limit' | 'offset'>>(() => {
    const range = periodRange(filters.period, filters.from, filters.to);
    return {
      ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
      ...(filters.person ? { actor: filters.person } : {}),
      ...(filters.category !== 'all' ? { category: filters.category } : {}),
      ...(filters.severity !== 'all' ? { severity: filters.severity } : {}),
      ...range,
    };
  }, [filters]);

  const query = useMemo<AuditLogFilters>(
    () => ({
      ...matching,
      limit: AUDIT_PAGE_SIZE,
      ...(filters.page > 1 ? { offset: (filters.page - 1) * AUDIT_PAGE_SIZE } : {}),
    }),
    [matching, filters.page],
  );

  const { data, error, isPending, isFetching, isPlaceholderData, refetch } =
    useAuditTrailPage(query);
  const { data: actors = [] } = useAuditActors();

  const entries = data?.entries ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const firstShown = total === 0 ? 0 : (filters.page - 1) * AUDIT_PAGE_SIZE + 1;
  const lastShown = Math.min(filters.page * AUDIT_PAGE_SIZE, total);

  // A link to a page past the end (pasted, or the filters now match fewer
  // entries) goes to the last page there is, not to an empty log. Until it
  // gets there the list reads as loading, never as "no entries".
  const pastTheEnd =
    Boolean(data) && !isPlaceholderData && filters.page > 1 && entries.length === 0;
  useEffect(() => {
    if (pastTheEnd) update({ page: total > 0 ? totalPages : 1 });
  }, [pastTheEnd, total, totalPages, update]);

  const personOptions = useMemo(
    () =>
      actors.map((actor) => ({
        value: actor.actorId,
        label: actorLabel(actor),
        count: actor.entries,
      })),
    [actors],
  );

  const handleExport = useCallback(async () => {
    setExporting(true);
    try {
      const result = await adminAuditApi.getAll(matching);
      downloadCsv(
        auditEntriesToCsv(result.entries),
        `audit-trail-${new Date().toISOString().split('T')[0]}.csv`,
      );
      if (result.truncated) {
        toast.warning(
          `Exported the newest ${formatNumber(result.entries.length)} of ${formatNumber(result.total)} entries. Narrow the dates to export the rest.`,
        );
      } else {
        toast.success(`Exported ${formatNumber(result.entries.length)} entries`);
      }
    } catch {
      toast.error("Couldn't export the audit trail. Nothing was downloaded.");
    } finally {
      setExporting(false);
    }
  }, [matching]);

  const onRowKeyDown = (event: React.KeyboardEvent, entry: AdminAuditEntry) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setOpenEntry(entry);
    }
  };

  return (
    <div className="ds-page">
      <BackLink label="Back to dashboard" onClick={onBack} />

      <PageHeader
        title="Audit trail"
        description="Who did what across the admin, and when. Entries cannot be edited or deleted."
        actions={
          <Button onClick={() => void handleExport()} disabled={exporting || total === 0}>
            <Download className="h-4 w-4" aria-hidden="true" />
            {exporting ? 'Exporting' : 'Export CSV'}
          </Button>
        }
      />

      <DsCard>
        {/* ── Filters ──────────────────────────────────────────────── */}
        <div className="ds-toolbar">
          <input
            type="search"
            className="ds-input max-w-full"
            placeholder="Search the audit trail"
            aria-label="Search the audit trail"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
          {personOptions.length > 0 && (
            <FilterChip
              label="Person"
              value={filters.person}
              allValue=""
              allLabel="Everyone"
              options={
                // A person from a pasted link who is not in the list still shows as set.
                filters.person && !personOptions.some((o) => o.value === filters.person)
                  ? [...personOptions, { value: filters.person, label: shortId(filters.person) }]
                  : personOptions
              }
              onChange={(person) => update({ person })}
            />
          )}
          <FilterChip<AuditActionCategory | 'all'>
            label="Category"
            value={filters.category}
            allValue="all"
            allLabel="All categories"
            options={AUDIT_CATEGORIES.map((category) => ({
              value: category,
              label: CATEGORY_LABEL[category],
            }))}
            onChange={(category) => update({ category })}
          />
          <FilterChip<AuditSeverity | 'all'>
            label="Severity"
            value={filters.severity}
            allValue="all"
            allLabel="All severities"
            options={AUDIT_SEVERITIES.map((severity) => ({
              value: severity,
              label: SEVERITY_LABEL[severity],
            }))}
            onChange={(severity) => update({ severity })}
          />
          <FilterChip<AuditPeriod>
            label="Period"
            value={filters.period}
            allValue="all"
            allLabel={PERIOD_LABEL.all}
            options={AUDIT_PERIODS.filter((period) => period !== 'all').map((period) => ({
              value: period,
              label: PERIOD_LABEL[period],
            }))}
            onChange={(period) => update({ period })}
          />
          {filters.period === 'custom' && (
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="audit-from" className="ds-lbl">
                From
              </Label>
              <Input
                id="audit-from"
                type="date"
                className="h-8 w-auto text-sm"
                value={filters.from}
                max={filters.to || undefined}
                onChange={(event) => update({ from: event.target.value })}
              />
              <Label htmlFor="audit-to" className="ds-lbl">
                To
              </Label>
              <Input
                id="audit-to"
                type="date"
                className="h-8 w-auto text-sm"
                value={filters.to}
                min={filters.from || undefined}
                onChange={(event) => update({ to: event.target.value })}
              />
            </div>
          )}
          {hasActiveFilters && <ClearFiltersButton onClick={clear} />}
          <span className="grow" />
          <span className="ds-meta" aria-live="polite">
            {isPending ? 'Loading' : `${formatNumber(total)} ${total === 1 ? 'entry' : 'entries'}`}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label="Refresh"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </Button>
        </div>

        {/* ── Entries ──────────────────────────────────────────────── */}
        {error && !data ? (
          <div className="p-4">
            <ErrorState
              title="Couldn't load the audit trail"
              description="Something went wrong while loading. No entries were changed."
              details={error instanceof Error ? error.message : undefined}
              onRetry={() => void refetch()}
            />
          </div>
        ) : isPending || (entries.length === 0 && filters.page > 1) ? (
          <div className="ds-meta px-4 py-12 text-center" aria-busy="true">
            Loading the audit trail
          </div>
        ) : entries.length === 0 ? (
          <DsState
            icon={<ClipboardList className="h-6 w-6" />}
            title={hasActiveFilters ? 'No entries match your filters' : 'No audit entries yet'}
            action={
              hasActiveFilters ? (
                <Button variant="outline" size="sm" onClick={clear}>
                  Clear filters
                </Button>
              ) : undefined
            }
          >
            {hasActiveFilters
              ? 'Change the search, person, category, severity or period to see more.'
              : 'Actions taken in the admin appear here as they happen.'}
          </DsState>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[130px] pl-4">When</TableHead>
                  <TableHead className="w-[190px]">Who</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead className="w-[160px]">Category</TableHead>
                  <TableHead className="w-[110px] pr-4">Severity</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => {
                  const who = actorLines(entry);
                  const CategoryIcon = CATEGORY_ICON[entry.category] ?? Server;
                  return (
                    <TableRow
                      key={entry.id}
                      className="cursor-pointer hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-nw-violet/60"
                      tabIndex={0}
                      role="button"
                      aria-label={`Open details: ${entry.summary}`}
                      onClick={() => setOpenEntry(entry)}
                      onKeyDown={(event) => onRowKeyDown(event, entry)}
                    >
                      <TableCell
                        className="pl-4 align-top tabular-nums"
                        title={formatAuditDateTime(entry.timestamp)}
                      >
                        <span className="block text-sm text-nw-ink">
                          {formatAuditDate(entry.timestamp)}
                        </span>
                        <span className="ds-meta block">{formatAuditTime(entry.timestamp)}</span>
                      </TableCell>
                      <TableCell className="align-top whitespace-normal">
                        <span className="block text-sm font-medium text-nw-ink">{who.primary}</span>
                        <span className="ds-meta block">{who.secondary}</span>
                      </TableCell>
                      <TableCell className="min-w-[260px] align-top whitespace-normal">
                        <span className="block text-sm leading-snug text-nw-ink">
                          {entry.summary}
                        </span>
                        <span className="ds-meta mt-0.5 block font-mono text-[11px] break-all">
                          {entry.action}
                          {entry.entityType &&
                            ` · ${humanise(entry.entityType).toLowerCase()}${
                              entry.entityId ? ` ${shortId(entry.entityId)}` : ''
                            }`}
                        </span>
                      </TableCell>
                      <TableCell className="align-top">
                        <span className="inline-flex items-center gap-1.5 text-sm text-nw-text-2">
                          <CategoryIcon className="h-3.5 w-3.5 text-nw-text-3" aria-hidden="true" />
                          {categoryLabel(entry.category)}
                        </span>
                      </TableCell>
                      <TableCell className="pr-4 align-top">
                        <DsPill tone={SEVERITY_TONE[entry.severity]}>
                          {SEVERITY_LABEL[entry.severity] ?? entry.severity}
                        </DsPill>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        {/* ── Pages ────────────────────────────────────────────────── */}
        {total > 0 && (
          <div className="flex flex-col gap-2 border-t border-nw-line-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => update({ page: filters.page - 1 })}
              disabled={filters.page <= 1 || isFetching}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Previous
            </Button>
            <span className="ds-meta text-center">
              Page {formatNumber(filters.page)} of {formatNumber(totalPages)}
              <span className="mx-1">·</span>
              {formatNumber(firstShown)}–{formatNumber(lastShown)} of {formatNumber(total)}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => update({ page: filters.page + 1 })}
              disabled={filters.page >= totalPages || isFetching}
            >
              Next
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        )}
      </DsCard>

      <AuditEntryDialog entry={openEntry} onClose={() => setOpenEntry(null)} />
    </div>
  );
}
