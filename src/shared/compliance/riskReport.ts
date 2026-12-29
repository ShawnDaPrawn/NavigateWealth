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
import { saDate } from './calendar.ts';
import { mediaEvidence, type AdverseMedia } from './adverseMedia.ts';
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
import {
  actingPersons,
  beneficialOwners,
  entityHasForeignPep,
  entityPepCategory,
  identityAccounted,
  isEntityKind,
  unscreenedParties,
  type ComplianceEntity,
  type ScreenedParty,
} from './entities.ts';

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

/** What step 2 is called for a company or a trust. */
export const ENTITY_STEP = 'Entity and people behind it';

/** The wizard's steps for one kind of subject: step 2 differs for a company or trust. */
export function reportSteps(kind: SubjectKind): readonly string[] {
  return isEntityKind(kind)
    ? REPORT_STEPS.map((s, i) => (i === 1 ? ENTITY_STEP : s))
    : REPORT_STEPS;
}

/** "Identity", or the entity step's name, for pointing a person at step 2. */
const stepTwo = (kind: SubjectKind) => (isEntityKind(kind) ? ENTITY_STEP : 'Identity');

/**
 * A company's or trust's details, confirmed by a person against the
 * registration document. There is no CIPC or Master's Office connection.
 */
export interface EntityCheck {
  confirmed: boolean;
  /** "CIPC registration certificate (CoR14.3)", "Trust deed and letters of authority". */
  documentType: string;
  /** YYYY-MM-DD: when the document was seen. */
  documentSeenOn: string;
  notes: string;
  confirmedBy: string;
  confirmedAt: string;
}

export function emptyEntityCheck(): EntityCheck {
  return {
    confirmed: false,
    documentType: '',
    documentSeenOn: '',
    notes: '',
    confirmedBy: '',
    confirmedAt: '',
  };
}

/** The entity check of a report, whatever its age or kind. */
export function entityCheckOf(report: { entity?: Partial<EntityCheck> | null }): EntityCheck {
  return { ...emptyEntityCheck(), ...(report.entity ?? {}) };
}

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
  /**
   * Company and trust reports: whether the match is with the entity or with
   * one of the people behind it. Absent on a report about one person.
   */
  concerns?: ScreenedParty;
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
  /** Company and trust reports: everyone this run screened, the entity first. */
  screened?: ScreenedParty[];
}

export interface ReportEvent {
  at: string;
  by: string;
  what: string;
}

/**
 * FICA s21A: why the relationship exists, what the firm expects to see and
 * where the money comes from, as the adviser recorded it on the report.
 */
export interface RelationshipDetails {
  purpose: string;
  /** How, and how often, money is expected to come in. */
  expectedPayments: string;
  /** Expected value over the next 12 months. */
  expectedValue: string;
  sourceOfFunds: string;
  /** Asked when the rating is High or the person is politically exposed. */
  sourceOfWealth: string;
}

export function emptyRelationship(): RelationshipDetails {
  return {
    purpose: '',
    expectedPayments: '',
    expectedValue: '',
    sourceOfFunds: '',
    sourceOfWealth: '',
  };
}

/**
 * The relationship block of a report, whatever its age. Reports written before
 * the block existed have none: every reader goes through here.
 */
export function relationshipOf(report: {
  relationship?: Partial<RelationshipDetails> | null;
}): RelationshipDetails {
  const empty = emptyRelationship();
  const stored = report.relationship ?? {};
  for (const key of Object.keys(empty) as Array<keyof RelationshipDetails>) {
    const value = stored[key];
    if (typeof value === 'string') empty[key] = value;
  }
  return empty;
}

/** Staff are screened, not onboarded: their reports do not ask about a relationship. */
export function asksRelationship(kind: SubjectKind): boolean {
  return kind !== 'staff';
}

/** One requirement as it stood when a report was signed off. */
export interface SnapshotRequirement extends Omit<RequirementRow, 'documents'> {
  /** Names only: the finished report lists documents, it does not link to them. */
  documents: Array<{ name: string; uploadedAt: string }>;
}

/**
 * What the person's record said when the report was finalised, and again when
 * it was approved. The finished report prints this, not the live record, so
 * evidence added later never appears on an earlier report.
 */
export interface ReportSnapshot {
  takenAt: string;
  rmcpVersion: string;
  retentionYears: number;
  relationship: RelationshipDetails;
  closeMonitoring: boolean;
  requirements: SnapshotRequirement[];
  /** Company and trust reports: the entity and the people behind it as they stood. */
  entity?: ComplianceEntity;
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
  /** Absent on reports written before it was asked. Read it with {@link relationshipOf}. */
  relationship?: RelationshipDetails;
  /** Company and trust reports only: the details confirmed against the registration document. */
  entity?: EntityCheck;
  /** Absent on drafts and on reports finalised before records were frozen. */
  snapshot?: ReportSnapshot;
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

/** Somebody confirmed a match on a list of politically exposed people. */
const pepMatchConfirmed = (report: Partial<Pick<RiskReport, 'screening'>>): boolean =>
  Boolean(report.screening?.hits.some((h) => h.listType === 'pep' && h.decision === 'confirmed'));

/**
 * Politically exposed: a confirmed match on a list, or, once the report is
 * finalised, the answer the adviser gave to the politically exposed question.
 */
export function pepConfirmed(report: Pick<RiskReport, 'screening' | 'pepCategory'>): boolean {
  return Boolean(report.pepCategory || pepMatchConfirmed(report));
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
  /** Company and trust reports: the entity record, whose people may be marked as exposed. */
  entity?: ComplianceEntity | null,
): string {
  const declared = scoreAnswers(framework, report.answers).declaredPep;
  const recorded = entityPepCategory(entity);
  if (recorded) return recorded;
  if (declared) return declared;
  return pepMatchConfirmed(report) ? 'Confirmed match on a list of politically exposed people' : '';
}

export function identityVerified(identity: IdentityCheck): boolean {
  return identity.method === 'manual' && identity.photoCompared && identity.namesMatch;
}

/** A rule of the RMCP that a rating may not fall below, whatever the score. */
export interface RatingFloor {
  band: Exclude<RiskBand, 'low'>;
  kind: 'answer' | 'media' | 'exposed';
  /** What sets it: the answer as it reads, or the finding in words. */
  because: string;
}

/**
 * Every floor under a report's rating, the highest first. FICA s21F–H: foreign
 * exposure is always High, domestic at least Medium, whatever the answers say.
 * A confirmed list match counts like an answer, or the report is signed off as
 * Low and nobody can approve it.
 */
export function ratingFloors(
  report: Pick<RiskReport, 'answers' | 'adverseMedia'> & Partial<Pick<RiskReport, 'screening'>>,
  framework: RmcpFramework,
  /** Company and trust reports: a politically exposed person behind the entity sets a floor. */
  entity?: ComplianceEntity | null,
): RatingFloor[] {
  const { alwaysHigh, atLeastMedium, declaredPep } = scoreAnswers(framework, report.answers);
  const floor = (band: RatingFloor['band'], kind: RatingFloor['kind']) => (because: string) => ({
    band,
    kind,
    because,
  });
  const relevant = report.adverseMedia.findings.some((f) => f.decision === 'relevant');
  const foreign = entityHasForeignPep(entity);
  const exposed = foreign
    ? 'A foreign politically exposed person behind the entity'
    : entityPepCategory(entity)
      ? 'A politically exposed person behind the entity'
      : pepMatchConfirmed(report)
        ? 'Confirmed match on a list of politically exposed people'
        : '';
  // The person or the list is no second reason where the answer about exposure
  // already asks for as much.
  const answered = (foreign ? alwaysHigh : [...alwaysHigh, ...atLeastMedium]).includes(declaredPep);
  const exposure = exposed && !answered ? [exposed] : [];
  return [
    ...alwaysHigh.map(floor('high', 'answer')),
    ...(relevant ? ['Relevant adverse media result'] : []).map(floor('high', 'media')),
    ...(foreign ? exposure : []).map(floor('high', 'exposed')),
    ...atLeastMedium.map(floor('medium', 'answer')),
    ...(foreign ? [] : exposure).map(floor('medium', 'exposed')),
  ];
}

/** The rating a draft would get if finalised now. */
export function currentRating(
  report: Pick<RiskReport, 'answers' | 'manualBand' | 'adverseMedia'> &
    Partial<Pick<RiskReport, 'screening'>>,
  framework: RmcpFramework,
  entity?: ComplianceEntity | null,
): { score: number; scoreBand: RiskBand; band: RiskBand } {
  const result = scoreAnswers(framework, report.answers);
  const [floor] = ratingFloors(report, framework, entity);
  const calculated = floor && isRaise(result.scoreBand, floor.band) ? floor.band : result.scoreBand;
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
export function finaliseBlockers(
  report: RiskReport,
  framework: RmcpFramework,
  /** The company or trust record. Needed, and only read, for a company or trust report. */
  entity?: ComplianceEntity | null,
): string[] {
  const blockers: string[] = [];
  const result = scoreAnswers(framework, report.answers);
  if (result.answered < result.questions) {
    const left = result.questions - result.answered;
    blockers.push(`${left} risk ${left === 1 ? 'question is' : 'questions are'} not answered.`);
  }
  const forEntity = isEntityKind(report.subjectKind);
  if (forEntity) blockers.push(...entityBlockers(report, framework, entity ?? null));
  else if (!identityVerified(report.identity)) blockers.push('Identity has not been verified.');
  else if (report.identity.idType === 'sa-id' && report.identity.idNumberValid === false) {
    blockers.push(
      'The ID number is not a valid South African ID number. Correct it, or record a passport instead.',
    );
  }
  const relationship = relationshipOf(report);
  const where = `step 2 (${stepTwo(report.subjectKind)})`;
  if (asksRelationship(report.subjectKind)) {
    if (!relationship.purpose.trim()) {
      blockers.push(`The purpose of the relationship is not recorded. Add it on ${where}.`);
    }
    if (!relationship.sourceOfFunds.trim()) {
      blockers.push(`The source of funds is not recorded. Add it on ${where}.`);
    }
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
  const { band } = currentRating(report, framework, entity);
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
  if (
    asksRelationship(report.subjectKind) &&
    needsSourceOfWealth(band, Boolean(pepCategoryOf(report, framework, entity))) &&
    !relationship.sourceOfWealth.trim()
  ) {
    blockers.push(
      `The source of wealth is not recorded. A High rating or a politically exposed person needs it: add it on ${where}.`,
    );
  }
  if (report.manualBand && !report.note.trim()) {
    blockers.push('Give a reason for changing the rating.');
  }
  return blockers;
}

/**
 * What a company or trust report needs in place of one person's identity: the
 * entity's details confirmed against its registration document, its beneficial
 * owners established, and each of them (and whoever acts for it) identified.
 */
function entityBlockers(
  report: RiskReport,
  framework: RmcpFramework,
  entity: ComplianceEntity | null,
): string[] {
  const where = `step 2 (${ENTITY_STEP})`;
  if (!entity) {
    return [
      `The ${report.subjectKind} record this report is about could not be found. It may have been removed.`,
    ];
  }
  const blockers: string[] = [];
  if (!entityCheckOf(report).confirmed) {
    blockers.push(
      `The entity details have not been confirmed against the registration document. Do it on ${where}.`,
    );
  }
  const ownership = beneficialOwners(entity);
  if (!ownership.owners.length) {
    blockers.push(
      entity.kind === 'trust'
        ? `No beneficial owner is identified for the trust. Record the founder, trustees and beneficiaries on ${where}.`
        : `No beneficial owner is identified, and no senior managing official is recorded as the last step of the cascade. Record them on ${where}.`,
    );
  }
  const unaccounted = ownership.owners.filter((o) => !identityAccounted(o.person));
  if (unaccounted.length) {
    blockers.push(
      `${unaccounted.length === 1 ? `The identity of beneficial owner ${unaccounted[0].person.fullName} is` : `The identities of ${unaccounted.length} beneficial owners are`} neither verified nor explained. Verify each one, or record the reason, on ${where}.`,
    );
  }
  const acting = actingPersons(entity);
  if (!acting.length) {
    blockers.push(
      `Nobody is recorded as acting on behalf of the ${entity.kind}. Add the person and their authority on ${where}.`,
    );
  } else if (acting.some((p) => !identityAccounted(p))) {
    blockers.push(
      `The identity of the person acting on behalf of the ${entity.kind} is neither verified nor explained. Do it on ${where}.`,
    );
  }
  // The record and the risk question must tell the same story: the question
  // carries the points and the rating floor, the record carries the names.
  const question = framework.factors
    .flatMap((f) => f.questions)
    .find((q) => q.source === 'entity-pep');
  if (
    question &&
    entityPepCategory(entity) &&
    question.answers[report.answers[question.id]] &&
    !scoreAnswers(framework, report.answers).declaredPep
  ) {
    blockers.push(
      'A person behind the entity is recorded as politically exposed, but the risk question about politically exposed people says there are none. Change the answer on step 1 (Risk questions), or correct the record.',
    );
  }
  // Screening covers the entity and the people behind it as they stood when
  // it ran. Anyone added or changed since has not been checked.
  // (A run always records who it covered; one that somehow did not is left
  // to the other checks rather than blocked on a guess.)
  if (report.screening?.screened) {
    const missed = unscreenedParties(entity, report.screening.screened);
    if (missed.length) {
      blockers.push(
        `${missed.length === 1 ? `${missed[0].name} was added or changed` : `${missed.length} parties were added or changed`} after screening ran, so ${missed.length === 1 ? 'has' : 'have'} not been screened. Run screening again on step 3 (Screening).`,
      );
    }
  }
  return blockers;
}

/** FICA s21F–G: where the person's wealth comes from is asked of the riskiest relationships. */
export function needsSourceOfWealth(band: RiskBand | null, politicallyExposed: boolean): boolean {
  return band === 'high' || politicallyExposed;
}

export function nextReviewDate(framework: RmcpFramework, band: RiskBand, from: string): string {
  return addMonths(saDate(from), framework.bandRules[band].reviewMonths);
}

/** "RR-2026-0042" from a year and a running number. */
export function reportNumber(year: number, sequence: number): string {
  return `RR-${year}-${String(sequence).padStart(4, '0')}`;
}

// ============================================================================
// The per-person record
// ============================================================================

export type RequirementStatus = 'done' | 'todo' | 'waiting' | 'expired';

/** A file stored as evidence for one requirement. The file itself is in private storage. */
export interface EvidenceDocument {
  id: string;
  name: string;
  contentType: string;
  size: number;
  /** Where the file is stored. Never taken from a request. */
  path: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface RequirementState {
  status: RequirementStatus;
  evidence: string;
  recordedBy: string;
  recordedAt: string;
  documents?: EvidenceDocument[];
}

/** Requirements a report proves by itself. They cannot be recorded by hand. */
export const REPORT_PROVEN_REQUIREMENTS: ReadonlySet<string> = new Set([
  'id',
  'tfs',
  'pep',
  'media',
]);

/**
 * Whether what is stored for a requirement says anything about its status. A
 * row that only holds attached documents does not: it must not hide what a
 * report proves. A status someone recorded by hand, "to do" included, does.
 */
export function hasRecordedStatus(state: RequirementState | undefined | null): boolean {
  return Boolean(
    state && (state.status !== 'todo' || state.evidence.trim() || state.recordedBy.trim()),
  );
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
  /** Files attached as evidence, whatever the status. */
  documents?: EvidenceDocument[];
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
    const state = hasRecordedStatus(stored) ? stored : (fromReport ?? stored);
    return {
      id: r.id,
      name: r.name,
      basis: r.basis,
      need: r.need,
      status: state?.status ?? 'todo',
      evidence: state?.evidence ?? '',
      recordedAt: state?.recordedAt ?? '',
      ...(stored?.documents?.length ? { documents: stored.documents } : {}),
    };
  });
}

/** What a finalised report proves about a requirement, if anything. */
function evidenceFromReport(id: string, report: RiskReport): RequirementState | null {
  if (report.status !== 'finalised' && report.status !== 'awaiting_approval') return null;
  const at = saDate(report.finalisedAt || report.updatedAt);
  const done = (evidence: string): RequirementState => ({
    status: 'done',
    evidence,
    recordedBy: report.finalisedBy || report.createdByName,
    recordedAt: at,
  });
  const sanctionsLists = (report.screening?.lists ?? []).filter(
    (l) => l.type === 'sanctions' && l.entries > 0,
  ).length;
  const frozen = report.snapshot?.entity ?? null;
  const ownership = frozen ? beneficialOwners(frozen) : null;
  switch (id) {
    // Company and trust reports. A person's report never carries these.
    case 'reg':
    case 'deed': {
      const check = entityCheckOf(report);
      return isEntityKind(report.subjectKind) && check.confirmed
        ? done(`${check.documentType || 'Registration document'} checked · ${report.number}`)
        : null;
    }
    case 'bo':
      return ownership?.owners.length
        ? done(
            ownership.tier === 'senior-official'
              ? `Senior managing official recorded as the last step of the cascade · ${report.number}`
              : `${ownership.owners.length} beneficial ${ownership.owners.length === 1 ? 'owner' : 'owners'} identified · ${report.number}`,
          )
        : null;
    case 'boid':
      return ownership?.owners.length && ownership.owners.every((o) => o.person.verified)
        ? done(`Every beneficial owner’s identity verified · ${report.number}`)
        : null;
    case 'id':
      return identityVerified(report.identity)
        ? done(`${report.identity.documentSeen || 'Document'} checked · ${report.number}`)
        : null;
    case 'tfs':
      return sanctionsChecked(report)
        ? done(`No match on ${sanctionsLists} sanctions ${sanctionsLists === 1 ? 'list' : 'lists'}`)
        : null;
    case 'pep':
      if (pepConfirmed(report))
        return done(`Politically exposed: ${report.pepCategory || 'confirmed match'}`);
      return pepListChecked(report)
        ? done('Asked in the risk questions; no match on the uploaded lists')
        : done('Asked in the risk questions; no list of politically exposed people was uploaded');
    case 'media':
      return report.adverseMedia.status === 'done'
        ? done(mediaEvidence(report.adverseMedia))
        : null;
    case 'purpose':
      return relationshipOf(report).purpose.trim() ? done(`Recorded in ${report.number}`) : null;
    case 'sof':
      return relationshipOf(report).sourceOfFunds.trim()
        ? done(`Recorded in ${report.number}`)
        : null;
    case 'sow':
      return relationshipOf(report).sourceOfWealth.trim()
        ? done(`Recorded in ${report.number}`)
        : null;
    case 'approve':
      return report.approvedAt
        ? {
            ...done(`Approved by ${report.approvedBy}`),
            recordedAt: saDate(report.approvedAt),
          }
        : report.status === 'awaiting_approval'
          ? { status: 'waiting', evidence: 'Waiting for approval', recordedBy: '', recordedAt: '' }
          : null;
    default:
      return null;
  }
}
