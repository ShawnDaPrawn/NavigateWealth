/**
 * Risk reports: one run of the RMCP for one client or staff member.
 *
 * A draft can be changed freely. Finalising freezes the score and rating under
 * the RMCP version that was live, writes the result onto the client's profile
 * (`complianceReview`, the seam `clientCompliance.ts` describes), and from then
 * on the report is a record. A High rating or a confirmed politically exposed
 * person waits for the key individual (FICA s21F–21G) before it takes effect.
 */

import {
  COMPLIANCE_REVIEW_PROFILE_KEY,
  normalizeComplianceReview,
  type ComplianceReview,
} from '../../../shared/compliance/clientComplianceReview.ts';
import {
  entityHasForeignPep,
  entityPepCategory,
  entityScreeningSubjects,
  isEntityKind,
  isForeignPep,
  type ComplianceEntity,
} from '../../../shared/compliance/entities.ts';
import {
  asksRelationship,
  currentRating,
  emptyAdverseMedia,
  emptyIdentity,
  emptySubjectRecord,
  entityCheckOf,
  finaliseBlockers,
  nextReviewDate,
  pepCategoryOf,
  pepConfirmed,
  relationshipOf,
  reportNumber,
  requirementRows,
  sanctionsChecked,
  sanctionsConfirmed,
  type AdverseMedia,
  type EntityCheck,
  type HitDecision,
  type IdentityCheck,
  type RelationshipDetails,
  type ReportSnapshot,
  type RequirementState,
  type RiskReport,
  type SubjectRecord,
} from '../../../shared/compliance/riskReport.ts';
import {
  isRaise,
  type RiskBand,
  scoreAnswers,
  type RmcpAnswers,
  type RmcpFramework,
  type SubjectKind,
} from '../../../shared/compliance/rmcp.ts';
import { checkSaIdNumber, type ScreeningSubject } from '../../../shared/compliance/screening.ts';
import { saDayPlus } from '../../../shared/compliance/calendar.ts';
import { APIError, NotFoundError } from './error.middleware.ts';
import {
  getMeta,
  getVersion,
  requireLiveConfig,
  saveMeta,
  type Actor,
} from './compliance-config-service.ts';
import { screen, screenParties } from './compliance-screening-service.ts';
import { clientProfileId, clientProfiles } from './repositories/client-adviser-repository.ts';
import {
  complianceEntities,
  riskReports,
  subjectRecords,
} from './repositories/compliance-repository.ts';

const now = () => new Date().toISOString();

function touch(report: RiskReport, actor: Actor, what: string): RiskReport {
  const at = now();
  return {
    ...report,
    updatedAt: at,
    history: [...report.history, { at, by: actor.name, what }],
  };
}

export async function listReports(): Promise<RiskReport[]> {
  const reports = await riskReports.listAll(
    'compliance risk reports: the reports list and registers',
  );
  return reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getReport(id: string): Promise<RiskReport> {
  const report = await riskReports.get(id);
  if (!report) throw new NotFoundError('Risk report not found');
  return report;
}

/**
 * The company or trust a report is about, as its record stands now. Null for a
 * report about a person, and for an entity that has since been removed.
 */
async function entityOf(
  report: Pick<RiskReport, 'subjectKind' | 'subjectId'>,
): Promise<ComplianceEntity | null> {
  if (!isEntityKind(report.subjectKind)) return null;
  return (await complianceEntities.get(report.subjectId)) ?? null;
}

/**
 * The answer the entity record gives to the "is anyone behind it politically
 * exposed" question, for the adviser to confirm: the answer that is always
 * High for a foreign exposure, the first other answer that scores for a
 * domestic one. Nothing is filled in when nobody is marked as exposed.
 */
function pepAnswerFromRecord(framework: RmcpFramework, entity: ComplianceEntity): RmcpAnswers {
  const exposed = entity.relatedPersons.filter((p) => p.pep);
  if (!exposed.length) return {};
  const question = framework.factors
    .flatMap((f) => f.questions)
    .find((q) => q.source === 'entity-pep');
  if (!question) return {};
  const foreign = exposed.some((p) => isForeignPep(p.pepCategory));
  const index = question.answers.findIndex((a) =>
    foreign ? a.alwaysHigh : a.points > 0 && !a.alwaysHigh,
  );
  return index >= 0 ? { [question.id]: index } : {};
}

function assertDraft(report: RiskReport): void {
  if (report.status !== 'draft') {
    throw new APIError('This report is finalised and cannot be changed.', 409, 'REPORT_LOCKED');
  }
}

export interface CreateReportInput {
  subjectId: string;
  subjectKind: SubjectKind;
  subjectName: string;
  reason: string;
  /** Answers to carry over or pre-fill, with the question ids that were pre-filled. */
  answers?: RmcpAnswers;
  prefilled?: string[];
  identity?: Partial<IdentityCheck>;
}

export async function createReport(input: CreateReportInput, actor: Actor): Promise<RiskReport> {
  const config = await requireLiveConfig();
  const framework = config.frameworks[input.subjectKind];
  if (framework.status !== 'live') {
    throw new APIError(
      'Reports for this type are not switched on yet. Its framework is still a draft.',
      409,
      'FRAMEWORK_DRAFT',
    );
  }
  // A company or trust is named by its own record, never by the request.
  let entity: ComplianceEntity | null = null;
  if (isEntityKind(input.subjectKind)) {
    entity = (await complianceEntities.get(input.subjectId)) ?? null;
    if (!entity || entity.kind !== input.subjectKind) {
      throw new NotFoundError('Company or trust not found');
    }
    if (entity.status === 'ended') {
      throw new APIError(
        'The relationship with this entity was declined or ended. A new report cannot be started.',
        409,
        'RELATIONSHIP_ENDED',
      );
    }
  }
  const open = (await listReports()).find(
    (r) => r.subjectId === input.subjectId && r.status === 'draft',
  );
  if (open) return open;
  const waiting = (await listReports()).find(
    (r) =>
      r.subjectId === input.subjectId &&
      (r.status === 'awaiting_approval' || r.status === 'stopped'),
  );
  if (waiting) {
    throw new APIError(
      waiting.status === 'stopped'
        ? `Report ${waiting.number} for this person was stopped on a sanctions match. It must be dealt with before another report starts.`
        : `Report ${waiting.number} for this person is waiting for approval. Approve it or send it back first.`,
      409,
      'REPORT_IN_PROGRESS',
    );
  }

  const meta = await getMeta();
  const year = String(new Date().getUTCFullYear());
  const sequence = (meta.reportSequence[year] ?? 0) + 1;
  await saveMeta({ reportSequence: { ...meta.reportSequence, [year]: sequence } });

  const known = new Set(framework.factors.flatMap((f) => f.questions.map((q) => q.id)));
  const fromRecord = entity ? pepAnswerFromRecord(framework, entity) : {};
  const answers = Object.fromEntries(
    Object.entries({ ...(input.answers ?? {}), ...fromRecord }).filter(([id]) => known.has(id)),
  );
  const prefilled = [...new Set([...(input.prefilled ?? []), ...Object.keys(fromRecord)])];
  const at = now();
  const report: RiskReport = {
    id: crypto.randomUUID(),
    number: reportNumber(Number(year), sequence),
    subjectId: input.subjectId,
    subjectKind: input.subjectKind,
    subjectName: entity?.name ?? input.subjectName,
    status: 'draft',
    step: 0,
    rmcpVersion: config.version,
    answers,
    prefilled: prefilled.filter((id) => id in answers),
    // A company or trust has no identity document of its own: step 2 confirms
    // its registration details and the people behind it instead.
    identity: entity ? emptyIdentity() : { ...emptyIdentity(), ...input.identity },
    screening: null,
    adverseMedia: emptyAdverseMedia(),
    score: null,
    scoreBand: null,
    band: null,
    manualBand: '',
    note: '',
    createdBy: actor.id,
    createdByName: actor.name,
    createdAt: at,
    updatedAt: at,
    reason: input.reason,
    finalisedAt: '',
    finalisedBy: '',
    approvedAt: '',
    approvedBy: '',
    approvalNote: '',
    nextReviewOn: '',
    history: [{ at, by: actor.name, what: `Report started: ${input.reason || 'new report'}` }],
  };
  await riskReports.put(report.id, report);
  return report;
}

export interface DraftPatch {
  step?: number;
  answers?: RmcpAnswers;
  identity?: Partial<IdentityCheck>;
  manualBand?: '' | RiskBand;
  note?: string;
  relationship?: Partial<RelationshipDetails>;
  /** Company and trust reports: the details confirmed against the registration document. */
  entity?: Partial<Pick<EntityCheck, 'confirmed' | 'documentType' | 'documentSeenOn' | 'notes'>>;
}

export async function updateDraft(
  id: string,
  patch: DraftPatch,
  actor: Actor,
): Promise<RiskReport> {
  const report = await getReport(id);
  assertDraft(report);
  const config = await requireLiveConfig();
  const framework = config.frameworks[report.subjectKind];
  let next = { ...report, updatedAt: now() };
  if (patch.step != null) next.step = Math.max(0, Math.min(4, patch.step));
  if (patch.answers) {
    next.answers = { ...report.answers, ...patch.answers };
    next.prefilled = report.prefilled.filter((q) => !(q in patch.answers!));
  }
  if (patch.note != null) next.note = patch.note;
  if (patch.relationship && asksRelationship(report.subjectKind)) {
    next.relationship = relationshipOf({
      relationship: { ...relationshipOf(report), ...patch.relationship },
    });
  }
  if (patch.manualBand != null) {
    const calculated = currentRating(
      { ...next, manualBand: '' },
      framework,
      await entityOf(report),
    ).band;
    if (patch.manualBand && !isRaise(calculated, patch.manualBand)) {
      throw new APIError(
        'A rating can be raised here. Only the key individual can lower one, when approving.',
        400,
        'RATING_NOT_RAISED',
      );
    }
    next.manualBand = patch.manualBand;
  }
  if (patch.identity) {
    const identity = { ...report.identity, ...patch.identity };
    identity.idNumberValid =
      identity.idType === 'sa-id' && identity.idNumber
        ? checkSaIdNumber(identity.idNumber).valid
        : null;
    const verifying = identity.method === 'manual' && report.identity.method !== 'manual';
    if (verifying) {
      if (!identity.documentSeen.trim()) {
        throw new APIError('Say which document you checked.', 400, 'IDENTITY_DOCUMENT');
      }
      identity.verifiedBy = actor.name;
      identity.verifiedAt = now();
      next = touch(next, actor, `Identity verified by hand: ${identity.documentSeen}`);
    }
    next.identity = identity;
  }
  if (patch.entity && isEntityKind(report.subjectKind)) {
    const before = entityCheckOf(report);
    const check: EntityCheck = { ...before, ...patch.entity };
    if (check.confirmed && !before.confirmed) {
      if (!check.documentType.trim()) {
        throw new APIError('Say which registration document you checked.', 400, 'ENTITY_DOCUMENT');
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(check.documentSeenOn)) {
        throw new APIError('Give the date you saw the document.', 400, 'ENTITY_DOCUMENT_DATE');
      }
      check.confirmedBy = actor.name;
      check.confirmedAt = now();
      next = touch(next, actor, `Entity details confirmed against: ${check.documentType}`);
    } else if (!check.confirmed) {
      check.confirmedBy = '';
      check.confirmedAt = '';
    }
    next.entity = check;
  }
  await riskReports.put(id, next);
  return next;
}

export async function runScreening(
  id: string,
  subject: ScreeningSubject,
  actor: Actor,
): Promise<{ report: RiskReport; emptyLists: string[] }> {
  const before = await getReport(id);
  assertDraft(before);
  // A company or trust is screened from its stored record: the entity under
  // its registered and trading names, and every person behind it. What the
  // request says about who to screen is ignored.
  const entity = await entityOf(before);
  if (!entity && isEntityKind(before.subjectKind))
    throw new NotFoundError('Company or trust not found');
  const parties = entity ? entityScreeningSubjects(entity) : null;
  const outcome = parties ? await screenParties(parties) : await screen(subject);
  // The check takes seconds, and the adviser can go on working in the draft
  // meanwhile: the result goes onto the report as it stands now.
  const report = await getReport(id);
  assertDraft(report);
  const at = now();
  const next = touch(
    {
      ...report,
      screening: {
        ranAt: at,
        ranBy: actor.name,
        lists: outcome.lists,
        hits: outcome.hits,
        ...(parties ? { screened: parties.map((p) => p.party) } : {}),
      },
    },
    actor,
    `${parties ? `The entity and ${parties.length - 1} related ${parties.length === 2 ? 'person' : 'people'} screened` : 'Screened'} against ${outcome.lists.filter((l) => l.entries).length} lists: ${outcome.hits.length} possible ${outcome.hits.length === 1 ? 'match' : 'matches'}`,
  );
  await riskReports.put(id, next);
  return { report: next, emptyLists: outcome.emptyLists };
}

export async function decideHit(
  id: string,
  hitId: string,
  decision: HitDecision,
  reason: string,
  actor: Actor,
): Promise<RiskReport> {
  const report = await getReport(id);
  assertDraft(report);
  const hit = report.screening?.hits.find((h) => h.id === hitId);
  if (!report.screening || !hit) throw new NotFoundError('Match not found');
  if (decision !== 'open' && !reason.trim()) {
    throw new APIError('Give the reason for your decision.', 400, 'DECISION_REASON');
  }
  const at = now();
  const hits = report.screening.hits.map((h) =>
    h.id === hitId
      ? {
          ...h,
          decision,
          reason,
          decidedBy: decision === 'open' ? '' : actor.name,
          decidedAt: decision === 'open' ? '' : at,
        }
      : h,
  );
  let next = touch(
    { ...report, screening: { ...report.screening, hits } },
    actor,
    decision === 'open'
      ? `Decision on “${hit.entryName}” reopened`
      : `“${hit.entryName}” ${decision === 'cleared' ? 'ruled out' : hit.concerns ? `confirmed as ${hit.concerns.name}` : 'confirmed as the same person'}: ${reason}`,
  );
  if (sanctionsConfirmed(next)) {
    next = {
      ...touch(next, actor, 'Sanctions match confirmed. Report stopped.'),
      status: 'stopped',
    };
    await markSanctionsMatch(next);
  }
  await riskReports.put(id, next);
  return next;
}

/** A stopped report can be reopened if the confirmation was a mistake. */
export async function reopenStopped(id: string, hitId: string, actor: Actor): Promise<RiskReport> {
  const report = await getReport(id);
  if (report.status !== 'stopped' || !report.screening) {
    throw new APIError('This report is not stopped.', 409, 'REPORT_NOT_STOPPED');
  }
  const hits = report.screening.hits.map((h) =>
    h.id === hitId
      ? { ...h, decision: 'open' as const, reason: '', decidedBy: '', decidedAt: '' }
      : h,
  );
  const next: RiskReport = {
    ...touch(
      { ...report, screening: { ...report.screening, hits } },
      actor,
      'Sanctions decision reopened',
    ),
    status: 'draft',
  };
  await riskReports.put(id, next);
  await clearSanctionsMatch(next);
  return next;
}

export async function saveAdverseMedia(
  id: string,
  media: AdverseMedia,
  actor: Actor,
  what: string,
): Promise<RiskReport> {
  const report = await getReport(id);
  assertDraft(report);
  const next = touch({ ...report, adverseMedia: media }, actor, what);
  await riskReports.put(id, next);
  return next;
}

export async function decideFinding(
  id: string,
  findingId: string,
  decision: '' | 'relevant' | 'dismissed',
  actor: Actor,
): Promise<RiskReport> {
  const report = await getReport(id);
  assertDraft(report);
  const finding = report.adverseMedia.findings.find((f) => f.id === findingId);
  if (!finding) throw new NotFoundError('Result not found');
  const findings = report.adverseMedia.findings.map((f) =>
    f.id === findingId ? { ...f, decision, decidedBy: decision ? actor.name : '' } : f,
  );
  return saveAdverseMedia(
    id,
    { ...report.adverseMedia, findings },
    actor,
    decision ? `Media result “${finding.title}” marked ${decision}` : 'Media decision reopened',
  );
}

export async function finalise(id: string, actor: Actor): Promise<RiskReport> {
  const report = await getReport(id);
  assertDraft(report);
  const config = await requireLiveConfig();
  const framework = config.frameworks[report.subjectKind];
  const entity = await entityOf(report);
  const blockers = finaliseBlockers(report, framework, entity);
  if (blockers.length) throw new APIError(blockers[0], 422, 'REPORT_INCOMPLETE');

  const rating = currentRating(report, framework, entity);
  const pepCategory = pepCategoryOf(report, framework, entity);
  const needsApproval = rating.band === 'high' || Boolean(pepCategory);
  const at = now();
  const next: RiskReport = {
    ...touch(report, actor, needsApproval ? 'Sent for approval' : 'Finalised'),
    status: needsApproval ? 'awaiting_approval' : 'finalised',
    step: 4,
    rmcpVersion: config.version,
    score: rating.score,
    scoreBand: rating.scoreBand,
    band: rating.band,
    pepCategory,
    finalisedAt: at,
    finalisedBy: actor.name,
    nextReviewOn: nextReviewDate(framework, rating.band, at),
  };
  // What the report recorded about the relationship goes onto the person's
  // record first, so the frozen copy below includes it.
  const record = await recordRelationship(next, actor);
  next.snapshot = takeSnapshot(next, framework, record, config.settings.retentionYears, entity);
  await riskReports.put(id, next);
  if (!needsApproval) await writeToProfile(next);
  return next;
}

/**
 * Copy the purpose, expected payments and expected value a client report
 * recorded onto the person's standing record, and mark the requirements the
 * report now proves. Documents already attached to them are kept.
 */
async function recordRelationship(report: RiskReport, actor: Actor): Promise<SubjectRecord> {
  const record = await getSubject(report.subjectId, report.subjectKind);
  if (!asksRelationship(report.subjectKind)) return record;
  const relationship = relationshipOf(report);
  const at = now();
  const requirements = { ...record.requirements };
  for (const [requirementId, given] of [
    ['purpose', relationship.purpose],
    ['sof', relationship.sourceOfFunds],
    ['sow', relationship.sourceOfWealth],
  ] as const) {
    if (!given.trim()) continue;
    const documents = requirements[requirementId]?.documents;
    requirements[requirementId] = {
      status: 'done',
      evidence: `Recorded in ${report.number}`,
      recordedBy: actor.name,
      recordedAt: at.slice(0, 10),
      ...(documents?.length ? { documents } : {}),
    };
  }
  const next: SubjectRecord = {
    ...record,
    subjectKind: report.subjectKind,
    purpose: relationship.purpose.trim() || record.purpose,
    expectedPayments: relationship.expectedPayments.trim() || record.expectedPayments,
    expectedValue: relationship.expectedValue.trim() || record.expectedValue,
    requirements,
    updatedAt: at,
  };
  await subjectRecords.put(report.subjectId, next);
  return next;
}

/**
 * The person's requirements and relationship exactly as they stand now, for
 * the report to print from then on. Taken at sign-off and again at approval,
 * because approval can change the rating and so what is required.
 */
function takeSnapshot(
  report: RiskReport,
  framework: RmcpFramework,
  record: SubjectRecord,
  retentionYears: number,
  /** The company or trust as it stands now, frozen with the people behind it. */
  entity: ComplianceEntity | null,
): ReportSnapshot {
  // The requirements read the frozen entity, so it goes on first.
  const frozen: RiskReport = entity
    ? { ...report, snapshot: { ...(report.snapshot as ReportSnapshot), entity } }
    : report;
  return {
    takenAt: now(),
    rmcpVersion: report.rmcpVersion,
    retentionYears,
    relationship: relationshipOf(report),
    closeMonitoring: record.closeMonitoring,
    ...(entity ? { entity } : {}),
    requirements: requirementRows(framework, report.band, record, frozen).map(
      ({ documents, ...row }) => ({
        ...row,
        documents: (documents ?? []).map((d) => ({ name: d.name, uploadedAt: d.uploadedAt })),
      }),
    ),
  };
}

export async function approve(
  id: string,
  input: { note: string; band?: RiskBand },
  actor: Actor,
): Promise<RiskReport> {
  const report = await getReport(id);
  if (report.status !== 'awaiting_approval') {
    throw new APIError('This report is not waiting for approval.', 409, 'REPORT_NOT_WAITING');
  }
  if (!input.note.trim()) throw new APIError('Say why you are satisfied.', 400, 'APPROVAL_NOTE');
  const config = await requireLiveConfig();
  // The answers are read against the RMCP version the report was scored
  // under: a later version may have reordered or re-flagged them.
  const scored = await getVersion(report.rmcpVersion);
  const framework = (scored ?? config).frameworks[report.subjectKind];
  const band = input.band ?? report.band ?? 'high';
  // An answer the RMCP rates High whatever the score, or adverse media a person
  // marked relevant, cannot be approved away to a lower rating.
  // The people behind an entity are read as they were frozen at sign-off.
  const frozenEntity = report.snapshot?.entity ?? null;
  const locked =
    scoreAnswers(framework, report.answers).alwaysHigh.length > 0 ||
    entityHasForeignPep(frozenEntity) ||
    report.adverseMedia.findings.some((f) => f.decision === 'relevant');
  if (locked && band !== 'high') {
    throw new APIError(
      'The RMCP rates this person High whatever the score, so the rating cannot be lowered.',
      422,
      'RATING_LOCKED',
    );
  }
  const floor =
    scoreAnswers(framework, report.answers).atLeastMedium.length > 0 ||
    pepConfirmed(report) ||
    Boolean(entityPepCategory(frozenEntity));
  if (floor && band === 'low') {
    throw new APIError(
      'The RMCP rates this person at least Medium, so the rating cannot be Low.',
      422,
      'RATING_LOCKED',
    );
  }
  const samePerson = Boolean(report.finalisedBy) && report.finalisedBy === actor.name;
  const at = now();
  const next: RiskReport = {
    ...touch(
      report,
      actor,
      band !== report.band
        ? `Approved, rating changed to ${band}: ${input.note}`
        : `Approved${samePerson ? ' by the same person who prepared the report' : ''}: ${input.note}`,
    ),
    status: 'finalised',
    band,
    approvedAt: at,
    approvedBy: actor.name,
    approvalNote: input.note,
    nextReviewOn: nextReviewDate(framework, band, at),
  };
  next.snapshot = takeSnapshot(
    next,
    framework,
    await getSubject(report.subjectId, report.subjectKind),
    (scored ?? config).settings.retentionYears,
    // Approval does not look at the entity again: what was frozen at sign-off stands.
    frozenEntity,
  );
  await riskReports.put(id, next);
  await writeToProfile(next);
  return next;
}

export async function sendBack(id: string, note: string, actor: Actor): Promise<RiskReport> {
  const report = await getReport(id);
  if (report.status !== 'awaiting_approval') {
    throw new APIError('This report is not waiting for approval.', 409, 'REPORT_NOT_WAITING');
  }
  if (!note.trim()) throw new APIError('Say what needs to change.', 400, 'SEND_BACK_NOTE');
  const next: RiskReport = {
    ...touch(report, actor, `Sent back: ${note}`),
    status: 'draft',
    score: null,
    scoreBand: null,
    band: null,
    pepCategory: '',
    finalisedAt: '',
    finalisedBy: '',
    nextReviewOn: '',
    // A draft has no frozen record: the next sign-off takes a new one.
    snapshot: undefined,
  };
  await riskReports.put(id, next);
  return next;
}

export async function deleteDraft(id: string): Promise<RiskReport> {
  const report = await getReport(id);
  assertDraft(report);
  await riskReports.remove(id);
  return report;
}

/**
 * Put the outcome on the client's profile, where the client drawer's Compliance
 * tab and the rest of the app read it. Staff reports stay in this module.
 */
async function writeToProfile(report: RiskReport): Promise<void> {
  if (report.subjectKind !== 'individual' || !report.band) return;
  const key = clientProfileId(report.subjectId);
  const profile = await clientProfiles.get(key);
  if (!profile) return;
  const current = normalizeComplianceReview(profile[COMPLIANCE_REVIEW_PROFILE_KEY]);
  const on = (report.approvedAt || report.finalisedAt).slice(0, 10);
  const review: ComplianceReview = {
    ...current,
    riskRating: report.band,
    riskRatingReason: `Risk report ${report.number}, score ${report.score} under RMCP version ${report.rmcpVersion}`,
    riskRatedAt: on,
    // Never record a clearance that no populated sanctions list stands behind.
    ...(sanctionsChecked(report)
      ? {
          sanctionsResult: 'clear' as const,
          sanctionsScreenedAt: (report.screening?.ranAt ?? '').slice(0, 10),
          sanctionsReference: report.number,
        }
      : {}),
    lastKycReviewDate: on,
    nextKycReviewDate: report.nextReviewOn,
  };
  await clientProfiles.put(key, { ...profile, [COMPLIANCE_REVIEW_PROFILE_KEY]: review });
}

/** A stop that was reopened: take the "confirmed match" this report put on the profile back off. */
async function clearSanctionsMatch(report: RiskReport): Promise<void> {
  if (report.subjectKind !== 'individual') return;
  const key = clientProfileId(report.subjectId);
  const profile = await clientProfiles.get(key);
  if (!profile) return;
  const current = normalizeComplianceReview(profile[COMPLIANCE_REVIEW_PROFILE_KEY]);
  if (current.sanctionsResult !== 'confirmed-match' || current.sanctionsReference !== report.number)
    return;
  await clientProfiles.put(key, {
    ...profile,
    [COMPLIANCE_REVIEW_PROFILE_KEY]: {
      ...current,
      sanctionsResult: '',
      sanctionsScreenedAt: '',
      sanctionsReference: '',
    } satisfies ComplianceReview,
  });
}

/**
 * Put a confirmed sanctions match on a client's profile. Used when a report
 * stops and when a match found by re-screening is confirmed.
 */
export async function markSanctionsMatch(
  report: Pick<RiskReport, 'subjectKind' | 'subjectId' | 'number'>,
): Promise<void> {
  if (report.subjectKind !== 'individual') return;
  const key = clientProfileId(report.subjectId);
  const profile = await clientProfiles.get(key);
  if (!profile) return;
  const current = normalizeComplianceReview(profile[COMPLIANCE_REVIEW_PROFILE_KEY]);
  await clientProfiles.put(key, {
    ...profile,
    [COMPLIANCE_REVIEW_PROFILE_KEY]: {
      ...current,
      sanctionsResult: 'confirmed-match',
      sanctionsScreenedAt: now().slice(0, 10),
      sanctionsReference: report.number,
    } satisfies ComplianceReview,
  });
}

// ============================================================================
// Reviews that have come due
// ============================================================================

/**
 * Start a draft review for everyone whose rating expires within the lead time
 * and who has no report in progress. Safe to call often: it does nothing when
 * there is nothing due.
 */
export async function createDueReviews(actor: Actor): Promise<RiskReport[]> {
  const config = await requireLiveConfig();
  const reports = await listReports();
  const horizon = saDayPlus(config.automation.draftLeadDays);
  const latest = new Map<string, RiskReport>();
  for (const r of reports) {
    if (r.status !== 'finalised') continue;
    const seen = latest.get(r.subjectId);
    if (!seen || (r.finalisedAt || '') > (seen.finalisedAt || '')) latest.set(r.subjectId, r);
  }
  // A relationship that was declined or ended is not reviewed again.
  const ended = new Set((await listSubjects()).filter((s) => s.endedAt).map((s) => s.subjectId));
  const drafting = new Set(reports.filter((r) => r.status !== 'finalised').map((r) => r.subjectId));
  const created: RiskReport[] = [];
  for (const last of latest.values()) {
    if (!last.nextReviewOn || last.nextReviewOn > horizon || drafting.has(last.subjectId)) continue;
    if (ended.has(last.subjectId)) continue;
    const carried = config.automation.copyLastAnswers
      ? await answersStillValid(last, config.frameworks[last.subjectKind])
      : {};
    if (config.frameworks[last.subjectKind].status !== 'live') continue;
    // A company or trust that was removed, or whose relationship ended, is not reviewed.
    if (isEntityKind(last.subjectKind)) {
      const entity = await entityOf(last);
      if (!entity || entity.status === 'ended') continue;
    }
    created.push(
      await createReport(
        {
          subjectId: last.subjectId,
          subjectKind: last.subjectKind,
          subjectName: last.subjectName,
          reason: `Review due ${last.nextReviewOn}`,
          answers: carried,
          prefilled: Object.keys(carried),
          identity: {
            idType: last.identity.idType,
            idNumber: last.identity.idNumber,
            address: last.identity.address,
          },
        },
        actor,
      ),
    );
  }
  return created;
}

/**
 * The answers of an earlier report that still mean the same thing. An answer
 * is stored as its position in the question, so it is only carried into a new
 * report when the question's answers read the same, in the same order, as
 * they did in the RMCP version the earlier report was scored under.
 */
export async function answersStillValid(
  last: RiskReport,
  current: RmcpFramework,
): Promise<RmcpAnswers> {
  const then = (await getVersion(last.rmcpVersion))?.frameworks[last.subjectKind];
  if (!then) return {};
  const labels = (fw: RmcpFramework) =>
    new Map(
      fw.factors.flatMap((f) =>
        f.questions.map((q) => [q.id, q.answers.map((a) => a.label).join('\u0000')] as const),
      ),
    );
  const [before, now] = [labels(then), labels(current)];
  return Object.fromEntries(
    Object.entries(last.answers).filter(([id]) => now.has(id) && now.get(id) === before.get(id)),
  );
}

// ============================================================================
// The per-person record
// ============================================================================

export async function getSubject(subjectId: string, kind: SubjectKind): Promise<SubjectRecord> {
  return (await subjectRecords.get(subjectId)) ?? emptySubjectRecord(subjectId, kind);
}

export async function listSubjects(): Promise<SubjectRecord[]> {
  return subjectRecords.listAll('compliance subject records: the People list');
}

export interface SubjectPatch {
  purpose?: string;
  expectedPayments?: string;
  expectedValue?: string;
  closeMonitoring?: boolean;
  requirement?: { id: string; state: RequirementState };
  ended?: { reason: string };
}

export async function updateSubject(
  subjectId: string,
  kind: SubjectKind,
  patch: SubjectPatch,
  actor: Actor,
): Promise<SubjectRecord> {
  const record = await getSubject(subjectId, kind);
  const at = now();
  const next: SubjectRecord = { ...record, subjectKind: kind, updatedAt: at };
  if (patch.purpose != null) next.purpose = patch.purpose;
  if (patch.expectedPayments != null) next.expectedPayments = patch.expectedPayments;
  if (patch.expectedValue != null) next.expectedValue = patch.expectedValue;
  if (patch.closeMonitoring != null) next.closeMonitoring = patch.closeMonitoring;
  if (patch.requirement) {
    // Documents are attached through their own routes: recording a status by
    // hand keeps them.
    const documents = record.requirements[patch.requirement.id]?.documents;
    next.requirements = {
      ...record.requirements,
      [patch.requirement.id]: {
        ...patch.requirement.state,
        recordedBy: actor.name,
        recordedAt: patch.requirement.state.recordedAt || at.slice(0, 10),
        documents: documents?.length ? documents : undefined,
      },
    };
  }
  if (patch.ended) {
    next.endedAt = at;
    next.endedReason = patch.ended.reason;
  }
  await subjectRecords.put(subjectId, next);
  return next;
}
