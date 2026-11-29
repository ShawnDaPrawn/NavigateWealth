/**
 * Pure helpers shared by the Reports list, the Start a report dialog and the
 * report wizard: wording, the provisional rating of a draft, and what can be
 * pre-filled honestly from a profile or from the last finalised report.
 */
import {
  currentRating,
  reportSteps,
  type IdentityCheck,
  type RiskBand,
  type RiskReport,
  type RmcpAnswers,
  type RmcpConfig,
  type RmcpFramework,
  type RmcpQuestion,
  type SubjectKind,
} from '../../../../../shared/compliance';
import type { Person } from '../subjects';

/** What one person is called on a row: "Client", "Staff member". */
export const KIND_LABELS: Record<SubjectKind, string> = {
  individual: 'Client',
  staff: 'Staff member',
  company: 'Company',
  trust: 'Trust',
};

/** "Step 2 of 5: Identity". Step 2 is named differently for a company or trust. */
export function stepText(step: number, kind: SubjectKind = 'individual'): string {
  const steps = reportSteps(kind);
  const index = Math.max(0, Math.min(steps.length - 1, step || 0));
  return `Step ${index + 1} of ${steps.length}: ${steps[index]}`;
}

export interface ShownRating {
  band: RiskBand | null;
  score: number | null;
  /** A draft's rating so far, worked out with the live RMCP. It can still change. */
  provisional: boolean;
}

/**
 * The rating to show for a report. A finished report shows what was recorded.
 * A draft shows where its answers stand under the live RMCP, once it has any.
 */
export function shownRating(report: RiskReport, live: RmcpConfig | null | undefined): ShownRating {
  if (report.status !== 'draft') {
    return { band: report.band, score: report.score, provisional: false };
  }
  const framework = live?.frameworks[report.subjectKind];
  if (!framework || Object.keys(report.answers).length === 0) {
    return { band: null, score: null, provisional: true };
  }
  const rating = currentRating(report, framework);
  return { band: rating.band, score: rating.score, provisional: true };
}

/** Newest first by when each was finalised or last changed. */
const newestFirst = (a: RiskReport, b: RiskReport) =>
  (b.finalisedAt || b.updatedAt).localeCompare(a.finalisedAt || a.updatedAt);

/** The draft already open for a person, if there is one. */
export function draftFor(reports: readonly RiskReport[], subjectId: string): RiskReport | null {
  return reports.find((r) => r.subjectId === subjectId && r.status === 'draft') ?? null;
}

/** The newest finalised report for a person: their current rating. */
export function lastFinalised(
  reports: readonly RiskReport[],
  subjectId: string,
): RiskReport | null {
  return (
    reports
      .filter((r) => r.subjectId === subjectId && r.status === 'finalised')
      .sort(newestFirst)[0] ?? null
  );
}

// ── Why a report is started ──────────────────────────────────────────────────

export const OTHER_REASON = 'Other';

const CLIENT_REASONS = [
  'New client',
  'Scheduled review',
  'Change in circumstances',
  'Trigger event',
  OTHER_REASON,
] as const;

const STAFF_REASONS = [
  'Staff onboarding',
  'Staff periodic screening',
  'Change in circumstances',
  'Trigger event',
  OTHER_REASON,
] as const;

/** The reasons offered for a kind of person, the usual one first. */
export function reasonsFor(kind: SubjectKind, hasEarlierReport: boolean): string[] {
  const reasons: string[] = [...(kind === 'staff' ? STAFF_REASONS : CLIENT_REASONS)];
  if (hasEarlierReport) {
    // Someone who has been rated before is most often being reviewed.
    const review = kind === 'staff' ? 'Staff periodic screening' : 'Scheduled review';
    return [review, ...reasons.filter((r) => r !== review)];
  }
  return reasons;
}

/** Reasons that are a review of an earlier rating, where its answers can be carried over. */
export function isReviewReason(reason: string): boolean {
  return reason === 'Scheduled review' || reason === 'Staff periodic screening';
}

// ── Pre-filling ──────────────────────────────────────────────────────────────

const SOUTH_AFRICA = /^(south africa|south african|sa|rsa|za|zaf)$/i;

const questionsOf = (framework: RmcpFramework): RmcpQuestion[] =>
  framework.factors.flatMap((f) => f.questions);

/**
 * Answers the profile settles beyond doubt. Today that is one case only: a
 * question filled from the profile's nationality, for a South African who
 * lives in South Africa, when exactly one answer says "South African citizen".
 * The declarations (politically exposed, tax residence, source of funds) are
 * not on the profile Compliance reads, so those questions are left to the
 * adviser.
 */
export function profileAnswers(
  framework: RmcpFramework,
  person: Person,
): { answers: RmcpAnswers; prefilled: string[] } {
  const answers: RmcpAnswers = {};
  const citizen = SOUTH_AFRICA.test(person.nationality.trim());
  const resident = SOUTH_AFRICA.test(person.country.trim());
  if (citizen && resident) {
    for (const question of questionsOf(framework)) {
      if (question.source !== 'profile-nationality') continue;
      const matches = question.answers
        .map((a, index) => ({ index, label: a.label.toLowerCase() }))
        .filter((a) => a.label.includes('south african citizen'));
      if (matches.length === 1) answers[question.id] = matches[0].index;
    }
  }
  return { answers, prefilled: Object.keys(answers) };
}

/** The last report's answers that still fit the live questions. */
export function carriedAnswers(framework: RmcpFramework, last: RiskReport): RmcpAnswers {
  const answers: RmcpAnswers = {};
  for (const question of questionsOf(framework)) {
    const chosen = last.answers[question.id];
    if (Number.isInteger(chosen) && chosen >= 0 && chosen < question.answers.length) {
      answers[question.id] = chosen;
    }
  }
  return answers;
}

/**
 * Where a pre-filled answer came from. Answers carried over from the last
 * report cover questions the profile cannot answer, which is how the two are
 * told apart.
 */
export type PrefillOrigin = 'profile' | 'last-report';

export function prefillOrigin(
  report: Pick<RiskReport, 'prefilled'>,
  framework: RmcpFramework,
): PrefillOrigin {
  const byId = new Map(questionsOf(framework).map((q) => [q.id, q]));
  // An answer read off the profile, or off the company or trust record, is not carried over.
  const fromRecord = new Set(['profile-nationality', 'entity-pep']);
  const carried = report.prefilled.some((id) => !fromRecord.has(byId.get(id)?.source ?? ''));
  return carried ? 'last-report' : 'profile';
}

/** The identity details a new report starts with. */
export function identityFromProfile(person: Person): Partial<IdentityCheck> {
  const passportOnly = !person.idNumber && Boolean(person.passportNumber);
  return {
    idType: passportOnly ? 'passport' : 'sa-id',
    idNumber: passportOnly ? person.passportNumber : person.idNumber,
    address: person.address,
  };
}

// ── Links ────────────────────────────────────────────────────────────────────

/** The person's own record in Client Management or Personnel. */
export function recordHref(kind: SubjectKind, id: string): string {
  // A company or trust has no record outside Compliance.
  if (kind === 'company' || kind === 'trust') {
    return (
      '/admin?module=compliance&tab=rmcp&rview=people&subject=' +
      kind +
      ':' +
      encodeURIComponent(id)
    );
  }
  return kind === 'staff'
    ? '/admin?module=personnel&person=' + encodeURIComponent(id)
    : '/admin?module=clients&client=' + encodeURIComponent(id);
}

/** A link is shown only when it is plain https: anything else is text. */
export function httpsUrl(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Which wizard step clears a blocker from `finaliseBlockers`. */
export function blockerStep(blocker: string): number {
  const text = blocker.toLowerCase();
  if (text.includes('risk question')) return 0;
  if (text.includes('identity') || text.includes('step 2') || text.includes('beneficial owner')) {
    return 1;
  }
  if (text.includes('adverse media') || text.includes('media result')) return 3;
  if (text.includes('screening') || text.includes('match')) return 2;
  return 4;
}
