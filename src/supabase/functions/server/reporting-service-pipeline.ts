/**
 * Applications and FNA pipeline reports and exports.
 * One slice of the reporting service — the ReportingService facade in
 * reporting-service.ts binds these as its methods.
 */
/**
 * Reporting Service
 * Fresh file moved to root to fix bundling issues
 */

import { saToday } from '../../../shared/compliance/calendar.ts';
import { analysisRows } from './repositories/reporting-analyses.ts';
import {
  readApplicationStatuses,
  applicationExportRows,
} from './repositories/reporting-applications-repository.ts';
import { createModuleLogger } from './stderr-logger.ts';
import type {
  DateRange,
  ApplicationsReport,
  FNAReport,
  ApplicationsPipelineRow,
  FNACompletionRow,
} from './reporting-types.ts';

// A report date is a South African business date, including its full last day.
function inWindow(raw: string, range?: DateRange) {
  if (!range?.startDate && !range?.endDate) return true;
  const value = new Date(raw);
  if (!Number.isFinite(value.getTime())) return false;
  const day = saToday(value);
  return (!range.startDate || day >= range.startDate) && (!range.endDate || day <= range.endDate);
}

function displayDate(raw: string) {
  const date = new Date(raw);
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString('en-ZA', { timeZone: 'Africa/Johannesburg' })
    : '';
}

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

  let total = 0;
  // Group by type and status
  const byType: Record<string, number> = {};
  const byStatus: Record<string, number> = {};

  for await (const fna of analysisRows()) {
    if (!inWindow(fna.createdAt || fna.created_at || '', dateRange)) continue;
    total++;
    const type = fna.type || 'unknown';
    const status = fna.status || 'unknown';

    byType[type] = (byType[type] || 0) + 1;
    byStatus[status] = (byStatus[status] || 0) + 1;
  }

  return {
    total,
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
 * Keep one row per application and filter on its submission date.
 */
export async function getApplicationsPipelineExport(
  dateRange?: DateRange,
): Promise<ApplicationsPipelineRow[]> {
  log.info('Generating Applications Pipeline spreadsheet export', { dateRange });

  const now = new Date();
  const rows: ApplicationsPipelineRow[] = [];

  for await (const a of applicationExportRows()) {
    const applicationId = a.key.slice('application:'.length);

    if (a.deprecated === true || a.stepNumber != null || /:step[_:]\d+$/.test(applicationId))
      continue;
    // Read only the submitted form fields needed by this projection.
    const personal = (a.personalInformation || a.personal || {}) as Record<string, unknown>;
    const meta = (a.formMeta || a._applicationMeta || a.meta || {}) as Record<string, unknown>;

    const firstName = (a.applicantFirst || personal.firstName || a.firstName || '') as string;
    const lastName = (a.applicantLast || personal.lastName || a.lastName || '') as string;
    const applicantName = [firstName, lastName].filter(Boolean).join(' ') || 'Unknown';

    const isDraft = ['draft', 'in_progress', 'invited'].includes(String(a.status));
    const submittedDate = (a.submitted_at ||
      a.submittedAt ||
      (isDraft ? '' : a.created_at || a.createdAt) ||
      '') as string;
    if (!inWindow(submittedDate, dateRange)) continue;
    const submitted = displayDate(submittedDate) ? new Date(submittedDate) : null;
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
      Email: (a.applicantEmail || a.formEmail || personal.email || a.email || '') as string,
      Phone: (a.applicantCell ||
        a.formPhone ||
        personal.phoneNumber ||
        personal.phone ||
        a.phone ||
        '') as string,
      Status: statusLabel,
      'Services Requested': servicesRequested,
      Urgency: (meta.urgency || a.urgency || '') as string,
      'Submitted Date': displayDate(submittedDate),
      'Last Updated': displayDate(updatedDate),
      'Days Since Submission': daysSinceSubmission,
    });
  }

  return rows;
}

/**
 * Export FNA completion data as flat rows for spreadsheet download.
 * Use the paginated domain projections shared with the FNA summary.
 */
export async function getFNACompletionExport(dateRange?: DateRange): Promise<FNACompletionRow[]> {
  log.info('Generating FNA Completion spreadsheet export', { dateRange });

  // FNA type label mapping
  const FNA_TYPE_LABELS: Record<string, string> = {
    risk: 'Risk Planning',
    'risk-planning': 'Risk Planning',
    medical: 'Medical Aid',
    'medical-aid': 'Medical Aid',
    retirement: 'Retirement Planning',
    'retirement-planning': 'Retirement Planning',
    estate: 'Estate Planning',
    'estate-planning': 'Estate Planning',
    tax: 'Tax Planning',
    'tax-planning': 'Tax Planning',
    investment: 'Investment Analysis',
    'investment-ina': 'Investment Analysis',
  };

  const rows: FNACompletionRow[] = [];

  for await (const f of analysisRows()) {
    const fnaId = f.reportId;
    const fnaType = (f.type || f.fnaType || 'unknown') as string;
    const typeLabel =
      FNA_TYPE_LABELS[fnaType] || fnaType.charAt(0).toUpperCase() + fnaType.slice(1);

    const status = (f.status || 'unknown') as string;
    const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);

    const createdDate = (f.createdAt || f.created_at || '') as string;

    if (!inWindow(createdDate, dateRange)) continue;
    const updatedDate = (f.updatedAt || f.updated_at || '') as string;
    const publishedDate = (f.publishedAt || f.published_at || '') as string;

    // Calculate days to complete (created → published, or created → now if still in progress)
    let daysToComplete: number | string = '';
    if (createdDate) {
      const created = new Date(createdDate);
      if (publishedDate) {
        const published = new Date(publishedDate);
        daysToComplete = Math.floor(
          (published.getTime() - created.getTime()) / (1000 * 60 * 60 * 24),
        );
      } else if (status !== 'published') {
        const now = new Date();
        daysToComplete = `${Math.floor((now.getTime() - created.getTime()) / (1000 * 60 * 60 * 24))} (in progress)`;
      }
    }

    rows.push({
      'FNA ID': fnaId,
      Type: typeLabel,
      Status: statusLabel,
      'Client ID': (f.clientId || f.client_id || '') as string,
      'Client Name': (f.clientName || f.client_name || '') as string,
      Adviser: (f.adviserName || f.adviser_name || f.adviserId || '') as string,
      'Created Date': displayDate(createdDate),
      'Last Updated': displayDate(updatedDate),
      'Published Date': displayDate(publishedDate),
      'Days to Complete': daysToComplete,
    });
  }

  return rows;
}
