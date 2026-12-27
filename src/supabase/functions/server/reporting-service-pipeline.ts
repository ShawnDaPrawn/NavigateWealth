/**
 * Applications and FNA pipeline reports and exports.
 * One slice of the reporting service — the ReportingService facade in
 * reporting-service.ts binds these as its methods.
 */
/**
 * Reporting Service
 * Fresh file moved to root to fix bundling issues
 */

import {
  readApplicationStatuses,
  applicationExportRows,
} from './repositories/reporting-applications-repository.ts';
import { getClientProfiles } from './repositories/integration-book-repository.ts';
import {
  listNeedsAnalyses,
  type NeedsAnalysisArea,
} from './repositories/needs-analysis-repository.ts';
import { resolveClientFullName } from './client-display-name.ts';
import { resolveAdminDisplayNames } from './communication-service-helpers.ts';
import { createModuleLogger } from './stderr-logger.ts';
import type {
  DateRange,
  ApplicationsReport,
  FNAReport,
  ApplicationsPipelineRow,
  FNACompletionRow,
} from './reporting-types.ts';

import { exportDay, inDateRange } from './reporting-days.ts';

const log = createModuleLogger('reporting-service');

/**
 * Get applications report
 */
export async function getApplicationsReport(dateRange?: DateRange): Promise<ApplicationsReport> {
  log.info('Generating applications report', { dateRange });

  const start = dateRange?.startDate ? new Date(dateRange.startDate) : undefined;
  const end = dateRange?.endDate ? new Date(dateRange.endDate) : undefined;
  // No record can satisfy a comparison against an invalid or reversed range.
  if (
    (start && Number.isNaN(start.getTime())) ||
    (end && Number.isNaN(end.getTime())) ||
    (start && end && end < start)
  )
    return { total: 0, byStatus: [] };

  const groups = await readApplicationStatuses(start, end);
  const total = [...groups.values()].reduce((sum, count) => sum + count, 0);
  return {
    total,
    byStatus: Array.from(groups, ([status, count]) => ({
      status,
      count,
      percentage: (count / total) * 100,
    })),
  };
}

/**
 * Get FNA report
 */
export async function getFNAReport(dateRange?: DateRange): Promise<FNAReport> {
  log.info('Generating FNA report', { dateRange });

  const analyses = await listNeedsAnalyses('needs analysis totals');

  // Group by type and status
  const byType: Record<string, number> = {};
  const byStatus: Record<string, number> = {};

  analyses.forEach(({ area, row }) => {
    const status = String(row.status || 'unknown');

    byType[area] = (byType[area] || 0) + 1;
    byStatus[status] = (byStatus[status] || 0) + 1;
  });

  return {
    total: analyses.length,
    byType: Object.entries(byType).map(([type, count]) => ({ type, count })),
    byStatus: Object.entries(byStatus).map(([status, count]) => ({ status, count })),
  };
}

// ========================================================================
// CUSTOM REPORTS
// ========================================================================

// ========================================================================
// EXPORT REPORTS (Spreadsheet Downloads)
// ========================================================================

/**
 * Export applications pipeline data as flat rows for spreadsheet download.
 * Keep all key suffixes and filter submitted dates only after resolving legacy spellings.
 */
export async function getApplicationsPipelineExport(
  dateRange?: DateRange,
): Promise<ApplicationsPipelineRow[]> {
  log.info('Generating Applications Pipeline spreadsheet export', { dateRange });

  const now = new Date();
  const rows: ApplicationsPipelineRow[] = [];

  for await (const a of applicationExportRows()) {
    const applicationId = a.key.slice('application:'.length);

    // Extract personal info if embedded
    const personal = (a.personalInformation || a.personal || {}) as Record<string, unknown>;
    const meta = (a._applicationMeta || a.meta || {}) as Record<string, unknown>;

    const firstName = (personal.firstName || a.firstName || '') as string;
    const lastName = (personal.lastName || a.lastName || '') as string;
    const applicantName = [firstName, lastName].filter(Boolean).join(' ') || 'Unknown';

    const submittedDate = (a.created_at || a.createdAt || a.submittedAt || '') as string;

    // Undated applications still appear in a dated spreadsheet. Keep the
    // inclusive end-of-day cutoff distinct from the pipeline summary.
    const submitted = submittedDate ? new Date(submittedDate) : null;
    if (submitted && !inDateRange(submitted, dateRange)) continue;

    const updatedDate = (a.updated_at || a.updatedAt || '') as string;

    const daysSinceSubmission = submitted
      ? Math.floor((now.getTime() - submitted.getTime()) / (1000 * 60 * 60 * 24))
      : 0;

    const status = (a.status || 'unknown') as string;
    const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);

    const servicesRequested = Array.isArray(meta.servicesRequested)
      ? (meta.servicesRequested as string[]).join('; ')
      : (meta.servicesRequested as string) || '';

    rows.push({
      'Application ID': applicationId,
      'Applicant Name': applicantName,
      Email: (personal.email || a.email || '') as string,
      Phone: (personal.phoneNumber || personal.phone || a.phone || '') as string,
      Status: statusLabel,
      'Services Requested': servicesRequested,
      Urgency: (meta.urgency || a.urgency || '') as string,
      'Submitted Date': exportDay(submittedDate),
      'Last Updated': exportDay(updatedDate),
      'Days Since Submission': daysSinceSubmission,
    });
  }

  return rows;
}

const AREA_LABELS: Record<NeedsAnalysisArea, string> = {
  risk: 'Risk Planning',
  medical: 'Medical Aid',
  retirement: 'Retirement Planning',
  estate: 'Estate Planning',
  tax: 'Tax Planning',
  investment: 'Investment Analysis',
};
const DAY_MS = 1000 * 60 * 60 * 24;

/** Export every saved needs analysis, drafts included, as flat rows for a spreadsheet. */
export async function getFNACompletionExport(dateRange?: DateRange): Promise<FNACompletionRow[]> {
  log.info('Generating FNA Completion spreadsheet export', { dateRange });

  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const analyses = (await listNeedsAnalyses('FNA completion report')).filter(({ row }) => {
    const created = text(row.createdAt);
    return !created || inDateRange(new Date(created), dateRange);
  });

  // The analyses hold ids. The tax one is signed 'Adviser' and has an adviserId.
  const adviserOf = (row: Record<string, unknown>) => text(row.adviserId) || text(row.createdBy);
  const [profiles, staff] = await Promise.all([
    getClientProfiles(analyses.map(({ row }) => text(row.clientId))),
    resolveAdminDisplayNames(analyses.map(({ row }) => adviserOf(row))),
  ]);

  return analyses.map(({ area, row }) => {
    const status = text(row.status) || 'unknown';
    const createdDate = text(row.createdAt);
    const publishedDate = text(row.publishedAt);
    const daysUntil = (end: number) => Math.floor((end - new Date(createdDate).getTime()) / DAY_MS);

    // Created to published, or to today while it is still a draft.
    let daysToComplete: number | string = '';
    if (createdDate && publishedDate) {
      daysToComplete = daysUntil(new Date(publishedDate).getTime());
    } else if (createdDate && status === 'draft') {
      daysToComplete = `${daysUntil(Date.now())} (in progress)`;
    }

    return {
      'FNA ID': text(row.id),
      Type: AREA_LABELS[area],
      Status: status.charAt(0).toUpperCase() + status.slice(1),
      'Client ID': text(row.clientId),
      'Client Name': resolveClientFullName(
        profiles.get(text(row.clientId)),
        undefined,
        text(row.clientName),
      ),
      Adviser: staff.get(adviserOf(row)) ?? '',
      'Created Date': exportDay(createdDate),
      'Last Updated': exportDay(text(row.updatedAt)),
      'Published Date': exportDay(publishedDate),
      'Days to Complete': daysToComplete,
    };
  });
}
