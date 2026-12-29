/**
 * What a second person did with a risk report: changed its rating, or sent it
 * back. Two people write a reason on a report, the adviser and the approver,
 * and neither may be given the other's words.
 */
import type { ComplianceEntity } from './entities.ts';
import { currentRating, type RiskReport } from './riskReport.ts';
import { isRaise, type RiskBand, type RmcpFramework } from './rmcp.ts';

export interface RatingChange {
  /** The rating the RMCP gives for the answers and the checks. */
  from: RiskBand;
  to: RiskBand;
  how: 'raised' | 'lowered';
  by: string;
  reason: string;
}

/**
 * Who moved a finished report away from the rating the RMCP gives, and why.
 * Null when nobody did: a rating lifted by a rule of the RMCP is not a change.
 *
 * `framework` has to be the one of the version the report was scored under.
 */
export function ratingChange(
  report: Pick<
    RiskReport,
    | 'answers'
    | 'manualBand'
    | 'adverseMedia'
    | 'screening'
    | 'band'
    | 'note'
    | 'finalisedBy'
    | 'approvedBy'
    | 'approvalNote'
  >,
  framework: RmcpFramework,
  entity?: ComplianceEntity | null,
): RatingChange | null {
  const from = currentRating({ ...report, manualBand: '' }, framework, entity).band;
  const signed = currentRating(report, framework, entity).band;
  const to = report.band ?? signed;
  if (to === from) return null;
  const approver = to !== signed;
  return {
    from,
    to,
    how: isRaise(from, to) ? 'raised' : 'lowered',
    by: approver ? report.approvedBy : report.finalisedBy,
    reason: approver ? report.approvalNote : report.note,
  };
}

/** What stands before the approver's words in the history of a report that was sent back. */
export const SENT_BACK = 'Sent back: ';

/** A draft that came back from the approver: who sent it back, when, and what they asked for. */
export function sentBack(
  report: Pick<RiskReport, 'status' | 'history'>,
): { by: string; at: string; note: string } | null {
  if (report.status !== 'draft') return null;
  const event = [...report.history].reverse().find((e) => e.what.startsWith(SENT_BACK));
  return event ? { by: event.by, at: event.at, note: event.what.slice(SENT_BACK.length) } : null;
}
