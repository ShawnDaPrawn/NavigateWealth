/** What can be done about one row of a person's due diligence checklist. */
import type { RequirementStatus } from '../../../../../../shared/compliance';
import type { ComplianceAccess } from '../../hooks';
import { PROVEN_BY_REPORT, type ChecklistRow } from './requirements';

export const STATUS_LABELS: Record<RequirementStatus, string> = {
  done: 'Done',
  todo: 'To do',
  waiting: 'Waiting',
  expired: 'Out of date',
};
/** What a person can do about one row, given where its status comes from. */
export type RowAction =
  | { type: 'record'; label: string }
  | { type: 'report'; label: string }
  | { type: 'relationship'; label: string }
  | { type: 'locked'; note: string }
  | { type: 'none' };

export function rowAction(row: ChecklistRow, access: ComplianceAccess, ended: boolean): RowAction {
  if (row.source === 'report') {
    return {
      type: 'locked',
      note: row.status === 'done' ? 'Proven by the risk report' : 'Decided on the risk report',
    };
  }
  if (PROVEN_BY_REPORT.has(row.id)) {
    return row.status === 'done' || ended
      ? { type: 'none' }
      : { type: 'report', label: 'Runs in the risk report' };
  }
  if (row.source === 'record' || (row.source === 'none' && row.id === 'purpose')) {
    return { type: 'relationship', label: row.source === 'record' ? 'Edit' : 'Record' };
  }
  if (row.source === 'none' && row.id === 'monitor') {
    return { type: 'relationship', label: 'Switch on' };
  }
  if (!access.canEdit) return { type: 'none' };
  if (row.id === 'approve') {
    return access.canApprove
      ? { type: 'record', label: row.source === 'manual' ? 'Change' : 'Approve' }
      : { type: 'locked', note: 'Needs the key individual or compliance officer' };
  }
  return { type: 'record', label: row.source === 'manual' ? 'Change' : 'Record' };
}
