/**
 * Risk reports and the per-person compliance record they feed.
 *
 * A risk report is one run of the RMCP for one person: the answers, the
 * identity check, the screening result with every decision taken on a possible
 * match, the optional adverse media check, and the sign-off. Once finalised it
 * is a record and does not change; a review is a new report.
 *
 * Imported by the SPA and by the Deno edge function: no aliases, no runtime
 * imports.
 */
import {
  addMonths,
  isRaise,
  requirementsForBand,
  scoreAnswers,
  type RiskBand,
  type RmcpAnswers,
  type RmcpFramework,
  type SubjectKind,
} from './rmcp.ts';
import type { ListType } from './screening.ts';

export type ReportStatus = 'draft' | 'awaiting_approval' | 'finalised' | 'stopped';
export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  draft: 'In progress',
  awaiting_approval: 'Awaiting approval',
  finalised: 'Finalised',
  stopped: 'Stopped',
};

export const REPORT_STEPS = [
  'Risk questions',
  'Identity',
  'Screening',
  'Adverse media',
  'Review and finalise',
] as const;

export interface IdentityCheck {
  /** How identity was verified. There is no Home Affairs connection yet. */
  method: '' | 'manual';
  idType: 'sa-id' | 'passport';
  idNumber: string;
  /** For a South African ID: whether the number itself is well formed. */
  idNumberValid: boolean | null;
  /** What the adviser looked at, e.g. "Smart ID card, original". */
  documentSeen: string;
  /** The adviser compared the photo on the document with the person. */
  photoCompared: boolean;
  namesMatch: boolean;
  address: string;
  proofOfAddress: string;
  notes: string;
  verifiedBy: string;
  verifiedAt: string;
}

export type HitDecision = 'open' | 'cleared' | 'confirmed';

export interface ScreeningHit {
  id: string;
  listId: string;
  listType: ListType;
  entryName: string;
  matchedName: string;
  score: number;
  dob: string;
  reference: string;
  details: string;
  notes: string[];
  decision: HitDecision;
  reason: string;
  decidedBy: string;
  decidedAt: string;
}

export interface ListResult {
  listId: string;
  name: string;
  type: ListType;
  /** The list version this report was checked against. */
  versionDate: string;
  entries: number;
  hits: number;
}

export interface ScreeningRun {
  ranAt: string;
  ranBy: string;
  lists: ListResult[];
  hits: ScreeningHit[];
}

export interface MediaFinding {
  id: string;
  title: string;
  source: string;
  date: string;
  url: string;
  summary: string;
  /** What the AI made of it. A person decides. */
  aiView: 'relevant' | 'possibly' | 'not_adverse';
  decision: '' | 'relevant' | 'dismissed';
  decidedBy: string;
}

export interface AdverseMedia {
  status: 'not_run' | 'skipped' | 'done' | 'unavailable';
  skipReason: string;
  ranAt: string;
  ranBy: string;
  findings: MediaFinding[];
  /** Why the check could not run, in plain words. */
  error: string;
}

export interface ReportEvent {
  at: string;
  by: string;
  what: string;
}

export interface RiskReport {
  id: string;
  /** "RR-2026-0042" */
  number: string;
  subjectId: string;
  subjectKind: SubjectKind;
  subjectName: string;
  status: ReportStatus;
  /** Index into {@link REPORT_STEPS} the draft has reached. */
  step: number;
  rmcpVersion: string;
  answers: RmcpAnswers;
  /** Question ids whose answer was pre-filled from the profile. */
  prefilled: string[];
  identity: IdentityCheck;
  screening: ScreeningRun | null;
  adverseMedia: AdverseMedia;
  /** Set when finalised, so later changes to the RMCP do not move it. */
  score: number | null;
  scoreBand: RiskBand | null;
  band: RiskBand | null;
  /** A rating chosen by hand. Empty keeps the calculated one. */
  manualBand: '' | RiskBand;
  note: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  /** Why the report exists: "New client", "Review due", "Address changed". */
  reason: string;
  finalisedAt: string;
  finalisedBy: string;
  approvedAt: string;
  approvedBy: string;
  approvalNote: string;
  /** YYYY-MM-DD */
  nextReviewOn: string;
  /**
   * Set when finalised: the person is politically exposed, by their own answer
   * or a confirmed list match. Empty or absent means not exposed.
   */
  pepCategory?: string;
  history: ReportEvent[];
}

export function emptyIdentity(): IdentityCheck {
  return {
    method: '',
    idType: 'sa-id',
    idNumber: '',
    idNumberValid: null,
    documentSeen: '',
    photoCompared: false,
    namesMatch: false,
    address: '',
    proofOfAddress: '',
    notes: '',
    verifiedBy: '',
    verifiedAt: '',
  };
}

export function emptyAdverseMedia(): AdverseMedia {
  return { status: 'not_run', skipReason: '', ranAt: '', ranBy: '', findings: [], error: '' };
}

/**
 * Whether the screening run actually compared the person with a sanctions list
 * that has entries. A run against empty lists finds nothing and proves nothing.
 */
export function sanctionsChecked(report: Pick<RiskReport, 'screening'>): boolean {
  return Boolean(report.screening?.lists.some((l) => l.type === 'sanctions' && l.entries > 0));
}

/** A confirmed match on a sanctions list ends the report: FICA s26B. */
export function sanctionsConfirmed(report: Pick<RiskReport, 'screening'>): boolean {
  return Boolean(
    report.screening?.hits.some((h) => h.listType === 'sanctions' && h.decision === 'confirmed'),
  );
}

/**
 * Politically exposed: a confirmed match on a list, or, once the report is
 * finalised, the answer the adviser gave to the politically exposed question.
 */
export function pepConfirmed(report: Pick<RiskReport, 'screening' | 'pepCategory'>): boolean {
  return Boolean(
    report.pepCategory ||
    report.screening?.hits.some((h) => h.listType === 'pep' && h.decision === 'confirmed'),
  );
}

/** Whether screening compared the person with a list of politically exposed people. */
export function pepListChecked(report: Pick<RiskReport, 'screening'>): boolean {
  return Boolean(report.screening?.lists.some((l) => l.type === 'pep' && l.entries > 0));
}

/**
 * What kind of politically exposed person this is, or '' when they are not.
 * The adviser's answer to the question counts as much as a list match: no
 * official list of politically exposed people exists.
 */
export function pepCategoryOf(
  report: Pick<RiskReport, 'answers' | 'screening'>,
  framework: RmcpFramework,
): string {
  const declared = scoreAnswers(framework, report.answers).declaredPep;
  if (declared) return declared;
  return report.screening?.hits.some((h) => h.listType === 'pep' && h.decision === 'confirmed')
    ? 'Confirmed match on a list of politically exposed people'
    : '';
}

export function identityVerified(identity: IdentityCheck): boolean {
  return identity.method === 'manual' && identity.photoCompared && identity.namesMatch;
}

/** The rating a draft would get if finalised now. */
export function currentRating(
  report: Pick<RiskReport, 'answers' | 'manualBand' | 'adverseMedia'>,
  framework: RmcpFramework,
): { score: number; scoreBand: RiskBand; band: RiskBand } {
  const result = scoreAnswers(framework, report.answers);
  const relevantMedia = report.adverseMedia.findings.some((f) => f.decision === 'relevant');
  const calculated: RiskBand = relevantMedia ? 'high' : result.band;
  // A rating chosen by hand can raise the calculated one, never lower it:
  // lowering is the approver's decision, taken when they approve.
  const manual = report.manualBand && isRaise(calculated, report.manualBand);
  return {
    score: result.total,
    scoreBand: result.scoreBand,
    band: manual ? (report.manualBand as RiskBand) : calculated,
  };
}

/**
 * Everything still standing between a draft and sign-off, in the order the
 * wizard asks for it. Empty means it can be finalised.
 */
export function finaliseBlockers(report: RiskReport, framework: RmcpFramework): string[] {
  const blockers: string[] = [];
  const result = scoreAnswers(framework, report.answers);
  if (result.answered < result.questions) {
    const left = result.questions - result.answered;
    blockers.push(`${left} risk ${left === 1 ? 'question is' : 'questions are'} not answered.`);
  }
  if (!identityVerified(report.identity)) blockers.push('Identity has not been verified.');
  else if (report.identity.idType === 'sa-id' && report.identity.idNumberValid === false) {
    blockers.push(
      'The ID number is not a valid South African ID number. Correct it, or record a passport instead.',
    );
  }
  if (!report.screening) blockers.push('Screening has not been run.');
  else if (!sanctionsChecked(report)) {
    blockers.push(
      'No sanctions list with entries was checked. Upload the sanctions list, then run screening again.',
    );
  } else if (sanctionsConfirmed(report)) {
    blockers.push('A sanctions match is confirmed. This report cannot be finalised.');
  } else if (report.screening.hits.some((h) => h.decision === 'open')) {
    blockers.push('A possible match is waiting for a decision.');
  }
  const { band } = currentRating(report, framework);
  const media = report.adverseMedia;
  const needsMedia = requirementsForBand(framework, band).some(
    (r) => r.id === 'media' && r.need === 'required',
  );
  if (needsMedia && media.status !== 'done') {
    blockers.push('An adverse media check is required for this rating.');
  }
  if (media.status === 'not_run' && !needsMedia) {
    blockers.push('Run the adverse media check or skip it.');
  }
  if (media.findings.some((f) => f.aiView !== 'not_adverse' && !f.decision)) {
    blockers.push('An adverse media result is waiting for a decision.');
  }
  if (report.manualBand && !report.note.trim()) {
    blockers.push('Give a reason for changing the rating.');
  }
  return blockers;
}

export function nextReviewDate(framework: RmcpFramework, band: RiskBand, from: string): string {
  return addMonths(from.slice(0, 10), framework.bandRules[band].reviewMonths);
}

/** "RR-2026-0042" from a year and a running number. */
export function reportNumber(year: number, sequence: number): string {
  return `RR-${year}-${String(sequence).padStart(4, '0')}`;
}

// ============================================================================
// The per-person record
// ============================================================================

export type RequirementStatus = 'done' | 'todo' | 'waiting' | 'expired';

export interface RequirementState {
  status: RequirementStatus;
  evidence: string;
  recordedBy: string;
  recordedAt: string;
}

/** Compliance facts about one client or staff member that outlive any one report. */
export interface SubjectRecord {
  subjectId: string;
  subjectKind: SubjectKind;
  /** Requirement id → what is on file for it. */
  requirements: Record<string, RequirementState>;
  /** FICA s21A: the nature and intended purpose of the relationship. */
  purpose: string;
  expectedPayments: string;
  expectedValue: string;
  /** Tell the compliance officer about every new product or payment. */
  closeMonitoring: boolean;
  /** Set when the relationship was declined or ended (FICA s21E). */
  endedAt: string;
  endedReason: string;
  updatedAt: string;
}

export function emptySubjectRecord(subjectId: string, subjectKind: SubjectKind): SubjectRecord {
  return {
    subjectId,
    subjectKind,
    requirements: {},
    purpose: '',
    expectedPayments: '',
    expectedValue: '',
    closeMonitoring: false,
    endedAt: '',
    endedReason: '',
    updatedAt: '',
  };
}

export interface RequirementRow {
  id: string;
  name: string;
  basis: string;
  need: 'required' | 'optional';
  status: RequirementStatus;
  evidence: string;
  recordedAt: string;
}

/**
 * The checklist for one person: what their rating requires and whether each
 * item is on file. With no finalised report the Low column applies, which is
 * the least the RMCP asks of anyone.
 */
export function requirementRows(
  framework: RmcpFramework,
  band: RiskBand | null,
  record: SubjectRecord | null,
  latest: RiskReport | null,
): RequirementRow[] {
  return requirementsForBand(framework, band ?? 'low').map((r) => {
    const stored = record?.requirements[r.id];
    const fromReport = latest ? evidenceFromReport(r.id, latest) : null;
    const state = stored ?? fromReport;
    return {
      id: r.id,
      name: r.name,
      basis: r.basis,
      need: r.need,
      status: state?.status ?? 'todo',
      evidence: state?.evidence ?? '',
      recordedAt: state?.recordedAt ?? '',
    };
  });
}

/** What a finalised report proves about a requirement, if anything. */
function evidenceFromReport(id: string, report: RiskReport): RequirementState | null {
  if (report.status !== 'finalised' && report.status !== 'awaiting_approval') return null;
  const at = (report.finalisedAt || report.updatedAt).slice(0, 10);
  const done = (evidence: string): RequirementState => ({
    status: 'done',
    evidence,
    recordedBy: report.finalisedBy || report.createdByName,
    recordedAt: at,
  });
  const lists = report.screening?.lists ?? [];
  switch (id) {
    case 'id':
      return identityVerified(report.identity)
        ? done(`${report.identity.documentSeen || 'Document'} checked · ${report.number}`)
        : null;
    case 'tfs':
      return sanctionsChecked(report)
        ? done(
            `No match on ${lists.filter((l) => l.type === 'sanctions' && l.entries > 0).length} sanctions lists`,
          )
        : null;
    case 'pep':
      if (pepConfirmed(report))
        return done(`Politically exposed: ${report.pepCategory || 'confirmed match'}`);
      return pepListChecked(report)
        ? done('Asked in the risk questions; no match on the uploaded lists')
        : done('Asked in the risk questions; no list of politically exposed people was uploaded');
    case 'media':
      return report.adverseMedia.status === 'done'
        ? done(
            report.adverseMedia.findings.some((f) => f.decision === 'relevant')
              ? 'Relevant results found'
              : 'Nothing adverse found',
          )
        : null;
    case 'approve':
      return report.approvedAt
        ? {
            ...done(`Approved by ${report.approvedBy}`),
            recordedAt: report.approvedAt.slice(0, 10),
          }
        : report.status === 'awaiting_approval'
          ? { status: 'waiting', evidence: 'Waiting for approval', recordedBy: '', recordedAt: '' }
          : null;
    default:
      return null;
  }
}
