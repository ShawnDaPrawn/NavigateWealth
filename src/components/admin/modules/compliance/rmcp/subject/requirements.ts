/**
 * One person's due diligence checklist and rating, worked out the same way on
 * the People list, the person's record and the finalised report.
 */
import {
  REPORT_PROVEN_REQUIREMENTS,
  hasRecordedStatus,
  pepConfirmed,
  requirementRows,
  type RequirementRow,
  type RiskBand,
  type RiskReport,
  type RmcpFramework,
  type SubjectRecord,
} from '../../../../../../shared/compliance';

/** Requirements a report proves by itself. They cannot be recorded by hand. */
export const PROVEN_BY_REPORT: ReadonlySet<string> = REPORT_PROVEN_REQUIREMENTS;

export interface ChecklistRow extends RequirementRow {
  /** Where the status comes from: a report, the record, or a note made by hand. */
  source: 'report' | 'record' | 'manual' | 'none';
  recordedBy: string;
}

const when = (report: RiskReport) => report.finalisedAt || report.approvedAt || report.updatedAt;

/** Newest first by the date each report was finalised. */
export function newestFirst(reports: readonly RiskReport[]): RiskReport[] {
  return [...reports].sort((a, b) =>
    (when(b) || b.createdAt).localeCompare(when(a) || a.createdAt),
  );
}

/** The report that sets the person's current rating: the latest finalised one. */
export function latestFinalised(reports: readonly RiskReport[]): RiskReport | null {
  return newestFirst(reports.filter((r) => r.status === 'finalised'))[0] ?? null;
}

/** A report still being worked on or waiting for approval. */
export function openReport(reports: readonly RiskReport[]): RiskReport | null {
  return (
    newestFirst(
      reports.filter((r) => r.status === 'draft' || r.status === 'awaiting_approval'),
    )[0] ?? null
  );
}

/**
 * The checklist for one person. On top of what a report proves and what was
 * recorded by hand, two items follow from the record itself: the purpose of the
 * relationship once it is written down, and closer monitoring once switched on.
 */
export function checklistRows(
  framework: RmcpFramework,
  band: RiskBand | null,
  record: SubjectRecord | null,
  latest: RiskReport | null,
): ChecklistRow[] {
  return requirementRows(framework, band, record, latest).map((row) => {
    const stored = record?.requirements[row.id];
    // A row that only holds attached documents says nothing about the status.
    if (stored && hasRecordedStatus(stored)) {
      return { ...row, source: 'manual', recordedBy: stored.recordedBy };
    }
    if (row.status !== 'todo') {
      return {
        ...row,
        source: 'report',
        recordedBy: (row.id === 'approve' ? latest?.approvedBy : latest?.finalisedBy) ?? '',
      };
    }
    if (row.id === 'purpose' && record?.purpose.trim()) {
      return {
        ...row,
        status: 'done',
        evidence: record.purpose.trim(),
        recordedAt: record.updatedAt.slice(0, 10),
        source: 'record',
        recordedBy: '',
      };
    }
    if (row.id === 'monitor' && record?.closeMonitoring) {
      return {
        ...row,
        status: 'done',
        evidence: 'Closer monitoring is switched on',
        recordedAt: record.updatedAt.slice(0, 10),
        source: 'record',
        recordedBy: '',
      };
    }
    return { ...row, source: 'none', recordedBy: '' };
  });
}

/** Required items done, out of required items. */
export function progress(rows: readonly RequirementRow[]): { done: number; required: number } {
  const required = rows.filter((r) => r.need === 'required');
  return { done: required.filter((r) => r.status === 'done').length, required: required.length };
}

/** Confirmed as politically exposed on the report that sets the rating. */
export const isPep = (latest: RiskReport | null) => Boolean(latest && pepConfirmed(latest));
