/**
 * Everything the finalised risk report says, worked out once from the report
 * and the configuration it was scored under. The on-screen pages and the PDF
 * both render this, so the two can never disagree.
 */
import {
  LIST_TYPE_LABELS,
  OWNERSHIP_TIER_LABELS,
  RISK_BAND_LABELS,
  beneficialOwners,
  currentRating,
  entityCheckOf,
  entityHasForeignPep,
  entityPepCategory,
  identityVerified,
  isEntityKind,
  isRaise,
  registrationLabel,
  rolesText,
  pepConfirmed,
  relationshipOf,
  sanctionsConfirmed,
  scoreAnswers,
  type BandRule,
  type ComplianceEntity,
  type RiskBand,
  type RiskReport,
  type RmcpFramework,
  type SubjectRecord,
} from '../../../../../../shared/compliance';
import { formatDate, formatDateTime } from '../../format';
import type { Person } from '../../subjects';
import { checklistRows, type ChecklistRow } from '../subject/requirements';

export type CheckTone = 'ok' | 'warn' | 'bad' | 'na';

export const BAND_COLOUR: Record<RiskBand, string> = {
  low: '#15803D',
  medium: '#B45309',
  high: '#B91C1C',
};
export const TONE_COLOUR: Record<CheckTone, string> = {
  ok: '#15803D',
  warn: '#B45309',
  bad: '#B91C1C',
  na: '#8C8577',
};

export const REPORT_PAGE_TITLES = (staff: boolean) =>
  [
    'Summary',
    staff ? 'Screening questions' : 'Risk assessment',
    'Verification and screening',
    'Requirements and sign-off',
  ] as const;

export interface ReportModelOptions {
  /**
   * The person's standing record as it is today. Only read for a report that
   * carries no frozen copy of its own (`report.snapshot`).
   */
  record?: SubjectRecord | null;
  /** From the RMCP settings; FICA s23 sets the minimum at five years. */
  retentionYears?: number;
  /** The adviser who looks after a client, when known. */
  adviserName?: string;
  /**
   * The company or trust as its record stands today. Only read for a report
   * that carries no frozen copy of its own (`report.snapshot.entity`).
   */
  entity?: ComplianceEntity | null;
}

/** One person behind a company or trust, as the report shows them. */
export interface OwnershipRow {
  name: string;
  roles: string;
  /** "40% directly", or empty. */
  holding: string;
  /** "Yes: holds 40% directly", or empty when they are not a beneficial owner. */
  beneficialOwner: string;
  identity: string;
  identityTone: CheckTone;
  screening: string;
  screeningTone: CheckTone;
  /** "Politically exposed: …", or empty. */
  exposure: string;
}

export interface Pair {
  label: string;
  value: string;
}

export interface ReportModel {
  report: RiskReport;
  staff: boolean;
  /** Set for a company or trust report: its wording and its ownership table differ. */
  entityKind: '' | 'company' | 'trust';
  version: string;
  name: string;
  firstName: string;
  eyebrow: string;
  subtitle: string;
  /** "12 Mar 2026": when the report was finalised, or last changed. */
  date: string;
  score: number;
  scoreBand: RiskBand;
  band: RiskBand;
  /** "High risk" */
  bandLabel: string;
  /** The lowest rating an approver may give: what the RMCP's own rules force. Empty when none. */
  lowestAllowed: '' | RiskBand;
  mediumFrom: number;
  highFrom: number;
  summary: string;
  rule: BandRule;
  /** Decision, due diligence level, next review. */
  outcome: Array<{ label: string; value: string; detail: string }>;
  tiles: Array<{ label: string; value: string; tone: CheckTone }>;
  drivers: Array<{ points: number; question: string; answer: string }>;
  factors: Array<{
    id: string;
    name: string;
    weight: number;
    score: number;
    questions: Array<{
      number: number;
      text: string;
      answer: string;
      points: number;
      max: number;
      alwaysHigh: boolean;
    }>;
  }>;
  totals: { score: string; fromScore: string; overrides: string; final: string };
  /** "Identity", or "Company details" / "Trust details" for an entity. */
  identityTitle: string;
  identity: Pair[];
  identityNote: string;
  /** Company and trust reports: who owns and controls it, with the beneficial owners marked. */
  ownership: {
    /** How the beneficial owners were arrived at. */
    basis: string;
    rows: OwnershipRow[];
    gaps: string[];
    /** Whether the people are frozen with the report or shown as they stand today. */
    note: string;
  } | null;
  screeningNote: string;
  lists: Array<{
    name: string;
    type: string;
    version: string;
    entries: string;
    result: string;
    tone: CheckTone;
  }>;
  decisions: Array<{
    entry: string;
    list: string;
    similarity: string;
    decision: string;
    reason: string;
    by: string;
    tone: CheckTone;
  }>;
  media: {
    status: string;
    note: string;
    findings: Array<{ source: string; what: string; aiView: string; decision: string }>;
  } | null;
  /** Staff only: the fit and proper checks kept on the person's record. */
  competence: Array<{ check: string; basis: string; result: string; tone: CheckTone }>;
  /** Clients only: purpose of the relationship and where the money comes from. */
  relationship: Pair[];
  requirements: Array<
    ChecklistRow & {
      evidenceText: string;
      /** "ID_front.pdf, uploaded 12 Mar 2026". Names only, never a link. Empty when none. */
      documentsText: string;
      tone: CheckTone;
    }
  >;
  requirementsMet: { done: number; required: number };
  /** True when the requirements and relationship come from the copy frozen at sign-off. */
  frozen: boolean;
  /** One line saying whether the requirements are frozen or shown as they stand today. */
  requirementsNote: string;
  /** "Prepared and approved by the same person." when that is so, otherwise empty. */
  signOffNote: string;
  declaration: string;
  signatures: Array<{ name: string; line: string; note?: string }>;
  history: Array<{ at: string; what: string; by: string }>;
  recordKeeping: string;
  legalBasis: string;
}

const FOOTER_FIRM =
  'Wealthfront (Pty) Ltd t/a Navigate Wealth is an authorised financial services provider, FSP 54606.';

/** First six digits, the rest hidden: enough to tell two people apart on paper. */
export function maskIdNumber(value: string): string {
  const v = value.replace(/\s+/g, '');
  if (!v) return '';
  return v.length <= 6 ? v : `${v.slice(0, 6)} •••• •• •`;
}

const lower = (band: RiskBand) => RISK_BAND_LABELS[band].toLowerCase();

const REQUIREMENT_TEXT = {
  todo: 'Outstanding',
  waiting: 'Waiting for approval',
  expired: 'Out of date',
} as const;

/** Shown in their own sections of the report, so not repeated under competence. */
const SHOWN_ELSEWHERE = new Set(['id', 'tfs', 'pep', 'media', 'approve']);

export function buildReportModel(
  report: RiskReport,
  framework: RmcpFramework,
  person: Person | null | undefined,
  options: ReportModelOptions = {},
): ReportModel {
  const staff = report.subjectKind === 'staff';
  const entityKind = isEntityKind(report.subjectKind) ? report.subjectKind : '';
  // The entity frozen with the report comes first. Only a report with no
  // frozen copy (a draft, a stopped one) reads the record as it is today.
  const frozenEntity = report.snapshot?.entity ?? null;
  const entity = entityKind ? (frozenEntity ?? options.entity ?? null) : null;
  const record = options.record ?? null;
  const name =
    (entityKind ? entity?.name : person?.name) ||
    report.subjectName ||
    (entityKind ? `Unnamed ${entityKind}` : 'Unnamed person');
  // A company or trust is called by its whole name.
  const firstName = entityKind ? name : name.split(' ')[0] || name;
  const version = report.rmcpVersion || '–';
  const date = formatDate(report.finalisedAt || report.updatedAt || report.createdAt);

  const scored = scoreAnswers(framework, report.answers);
  const live = currentRating(report, framework, entity);
  const score = report.score ?? live.score;
  const scoreBand = report.scoreBand ?? live.scoreBand;
  const band = report.band ?? live.band;
  const rule = framework.bandRules[band];
  const bandLabel =
    report.status === 'stopped' ? 'Stopped: no rating' : `${RISK_BAND_LABELS[band]} risk`;

  const relevantMedia = report.adverseMedia.findings.filter((f) => f.decision === 'relevant');
  // What the RMCP itself gives: the score, lifted by any answer that forces
  // High or rules out Low. Only a difference from this is a person's change.
  const calculated: RiskBand = currentRating({ ...report, manualBand: '' }, framework, entity).band;
  const exposedBehind = entityPepCategory(entity);
  const changed = band !== calculated;
  const changedHow = changed ? (isRaise(calculated, band) ? 'raised' : 'lowered') : '';
  const signedBy = report.finalisedBy || report.createdByName || 'the adviser';
  const pep = pepConfirmed(report);
  const stopped = report.status === 'stopped';
  const waiting = report.status === 'awaiting_approval';

  // ── Page 1 ────────────────────────────────────────────────────────────────
  let summary = `${firstName} is rated ${bandLabel.toLowerCase()} under the Navigate Wealth risk management and compliance programme, version ${version}.`;
  if (changed) {
    summary += ` The answers give a score of ${score} (${lower(calculated)}); the rating was ${changedHow} to ${lower(band)} by ${report.approvedBy || signedBy}.`;
  } else if (scored.alwaysHigh.length) {
    summary += ` An override applies: ${scored.alwaysHigh[0].toLowerCase()}.`;
  } else if (scored.atLeastMedium.length && scoreBand === 'low') {
    summary += ` The answers score ${score}, and the rating is at least medium because of: ${scored.atLeastMedium[0].toLowerCase()}.`;
  } else if (relevantMedia.length && scoreBand !== 'high') {
    summary += ' A relevant adverse media result makes the rating high.';
  } else if ((exposedBehind || pep) && band !== scoreBand) {
    summary += ` The answers score ${score}, and the rating is ${entityHasForeignPep(entity) ? 'high' : 'at least medium'} because ${entityKind ? 'a person behind it' : firstName} is politically exposed.`;
  }
  if (stopped) {
    summary =
      `This report was stopped because a sanctions match was confirmed for ${firstName}. ` +
      'No rating takes effect and the relationship may not start or continue.';
  }

  const decision: [string, string] = stopped
    ? ['Report stopped', 'A sanctions match was confirmed. See the screening results.']
    : waiting
      ? [
          'Awaiting approval',
          'The key individual or compliance officer must approve before the rating takes effect.',
        ]
      : staff
        ? band === 'high'
          ? [
              'Approved with enhanced screening',
              `Approved by ${report.approvedBy || signedBy}. Closer supervision applies.`,
            ]
          : ['Screening complete', 'No concerns recorded about competence or integrity.']
        : report.approvedAt
          ? pep
            ? ['Approved by senior management', 'Politically exposed. Approval is on record.']
            : [
                'Approved with enhanced measures',
                `Approved by ${report.approvedBy}. Closer monitoring applies.`,
              ]
          : [
              'Risk rating finalised',
              `${rule.dueDiligence} applies. See the requirements for what is still outstanding.`,
            ];

  const nextReview = report.nextReviewOn
    ? formatDate(report.nextReviewOn)
    : stopped
      ? 'None'
      : 'Set on approval';
  const outcome = [
    { label: 'Decision', value: decision[0], detail: decision[1] },
    {
      label: staff ? 'Screening level' : 'Due diligence applied',
      value: rule.dueDiligence,
      detail: rule.note,
    },
    {
      label: 'Next review',
      value: nextReview,
      detail: stopped
        ? 'No review is scheduled: the report was stopped.'
        : `Every ${rule.reviewMonths} months, or sooner if the ${staff ? 'role' : 'profile'} changes.`,
    },
  ];

  // A report that was signed off carries its own copy of the requirements as
  // they stood then. Older reports, and stopped ones, have none: those read the
  // person's record as it is today, and the document says so.
  const snapshot = report.snapshot ?? null;
  const rows: ChecklistRow[] = snapshot
    ? snapshot.requirements.map(({ documents: _documents, ...row }) =>
        row.id === 'monitor' && row.status === 'todo' && snapshot.closeMonitoring
          ? {
              ...row,
              status: 'done',
              evidence: 'Closer monitoring is switched on',
              recordedAt: snapshot.takenAt.slice(0, 10),
              source: 'record',
              recordedBy: '',
            }
          : { ...row, source: 'none', recordedBy: '' },
      )
    : checklistRows(framework, band, record, report);
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const documentsById = new Map<string, Array<{ name: string; uploadedAt: string }>>(
    snapshot
      ? snapshot.requirements.map((r) => [r.id, r.documents])
      : rows.map((r) => [r.id, r.documents ?? []]),
  );
  const requirementsNote = snapshot
    ? `Requirements, evidence and the relationship are shown as they stood on ${formatDate(snapshot.takenAt)}, when the report was ${report.approvedAt ? 'approved' : 'signed off'}. Anything added later is on the ${entityKind ? `${entityKind}’s` : 'person’s'} record, not here.`
    : stopped || report.status === 'draft'
      ? 'Requirements shown as they stand today: a report that was not signed off keeps no frozen record.'
      : 'Requirements shown as they stand today; this report predates frozen records.';

  const screening = report.screening;
  const openHits = screening?.hits.filter((h) => h.decision === 'open').length ?? 0;
  const sanctionsTile: ReportModel['tiles'][number] = !screening
    ? { label: 'Sanctions', value: 'Not screened', tone: 'warn' }
    : sanctionsConfirmed(report)
      ? { label: 'Sanctions', value: 'Match confirmed', tone: 'bad' }
      : openHits
        ? { label: 'Sanctions', value: 'Decision pending', tone: 'warn' }
        : { label: 'Sanctions', value: 'Clear', tone: 'ok' };
  const idOk = identityVerified(report.identity);
  const entityCheck = entityCheckOf(report);
  const owned = entity ? beneficialOwners(entity) : null;
  const tiles: ReportModel['tiles'] = entityKind
    ? [
        {
          label: entityKind === 'trust' ? 'Trust details' : 'Company details',
          value: entityCheck.confirmed ? 'Confirmed' : 'Not confirmed',
          tone: entityCheck.confirmed ? 'ok' : 'warn',
        },
        {
          label: 'Beneficial owners',
          value: owned?.owners.length
            ? `${owned.owners.length} identified`
            : entity
              ? 'None identified'
              : 'Record not found',
          tone: owned?.owners.length ? (owned.gaps.length ? 'warn' : 'ok') : 'bad',
        },
      ]
    : [
        {
          label: 'Identity',
          value: idOk ? 'Verified' : 'Not verified',
          tone: idOk ? 'ok' : 'warn',
        },
      ];
  if (!staff && !entityKind) {
    tiles.push({
      label: 'Address',
      value: report.identity.proofOfAddress
        ? 'Proof on file'
        : report.identity.address
          ? 'As declared'
          : 'Not recorded',
      tone: report.identity.proofOfAddress || report.identity.address ? 'ok' : 'na',
    });
  }
  tiles.push(sanctionsTile, {
    label: 'Politically exposed',
    value: pep ? `Yes${report.pepCategory ? `: ${report.pepCategory}` : ''}` : 'No',
    tone: pep ? 'warn' : 'ok',
  });
  if (staff) {
    for (const [id, label] of [
      ['crim', 'Criminal record'],
      ['credit', 'Credit'],
      ['qual', 'Qualifications'],
      ['debar', 'Debarment'],
    ] as const) {
      const row = rowById.get(id);
      if (!row) continue;
      tiles.push({
        label,
        value: row.status === 'done' ? 'On file' : REQUIREMENT_TEXT[row.status],
        tone: row.status === 'done' ? 'ok' : row.need === 'optional' ? 'na' : 'warn',
      });
    }
  } else {
    const media = report.adverseMedia;
    tiles.push({
      label: 'Adverse media',
      value:
        media.status === 'done'
          ? relevantMedia.length
            ? `${relevantMedia.length} relevant`
            : 'Nothing adverse'
          : media.status === 'skipped'
            ? 'Skipped'
            : 'Not run',
      tone: media.status === 'done' ? (relevantMedia.length ? 'warn' : 'ok') : 'na',
    });
  }

  // ── Page 2 ────────────────────────────────────────────────────────────────
  let number = 0;
  const factors = framework.factors.map((factor, index) => ({
    id: factor.id,
    name: factor.name,
    weight: factor.weight,
    score: scored.factors[index]?.score ?? 0,
    questions: factor.questions.map((question) => {
      number += 1;
      const chosen = question.answers[report.answers[question.id]];
      return {
        number,
        text: question.text,
        answer: chosen?.label ?? 'Not answered',
        points: chosen?.points ?? 0,
        max: Math.max(0, ...question.answers.map((a) => a.points)),
        alwaysHigh: Boolean(chosen?.alwaysHigh),
      };
    }),
  }));
  const drivers = factors
    .flatMap((f) => f.questions)
    .filter((q) => q.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 3)
    .map((q) => ({ points: q.points, question: q.text, answer: q.answer }));
  const totals = {
    score: `${score} of 100`,
    fromScore: RISK_BAND_LABELS[scoreBand],
    overrides:
      scored.alwaysHigh[0] ??
      (relevantMedia.length
        ? 'Relevant adverse media result'
        : exposedBehind
          ? 'A politically exposed person behind the entity'
          : 'None'),
    final: RISK_BAND_LABELS[band] + (changed ? ` (${changedHow})` : ''),
  };

  // ── Page 3 ────────────────────────────────────────────────────────────────
  const id = report.identity;
  const personIdentity: Pair[] = [
    {
      label: 'How it was checked',
      value: id.method === 'manual' ? 'A person looked at the document' : 'Not checked',
    },
    { label: 'Document seen', value: id.documentSeen || 'Not recorded' },
    {
      label: id.idType === 'passport' ? 'Passport number' : 'ID number',
      value:
        (maskIdNumber(id.idNumber) || 'Not recorded') +
        (id.idType === 'sa-id' && id.idNumberValid != null
          ? id.idNumberValid
            ? ' · well formed'
            : ' · not a valid number'
          : ''),
    },
    { label: 'Names match the document', value: id.namesMatch ? 'Yes' : 'No' },
    {
      label: 'Photo compared with the person',
      value: id.photoCompared ? 'Yes' : 'No',
    },
    {
      label: 'Checked',
      value: id.verifiedAt
        ? `${formatDate(id.verifiedAt)} by ${id.verifiedBy || 'unknown'}`
        : 'Not yet',
    },
    { label: 'Address', value: id.address || person?.address || 'Not recorded' },
    { label: 'Proof of address', value: id.proofOfAddress || 'Not recorded' },
    ...(id.notes ? [{ label: 'Notes', value: id.notes }] : []),
  ];

  const lists: ReportModel['lists'] = (screening?.lists ?? []).map((list) => {
    const hits = screening?.hits.filter((h) => h.listId === list.listId) ?? [];
    const [result, tone]: [string, CheckTone] = hits.some((h) => h.decision === 'confirmed')
      ? ['Match confirmed', list.type === 'sanctions' ? 'bad' : 'warn']
      : hits.some((h) => h.decision === 'open')
        ? ['Waiting for a decision', 'warn']
        : hits.length
          ? ['Possible match ruled out', 'ok']
          : ['No match', 'ok'];
    return {
      name: list.name,
      type: LIST_TYPE_LABELS[list.type] ?? list.type,
      version: formatDate(list.versionDate),
      entries: list.entries.toLocaleString('en-ZA').replace(/[,\u00A0\u202F]/g, ' '),
      result,
      tone,
    };
  });
  const listName = new Map((screening?.lists ?? []).map((l) => [l.listId, l.name]));
  const decisions: ReportModel['decisions'] = (screening?.hits ?? []).map((hit) => ({
    entry:
      hit.entryName +
      (hit.matchedName && hit.matchedName !== hit.entryName
        ? ` (listed as ${hit.matchedName})`
        : '') +
      // A company or trust report says whom each match is about.
      (hit.concerns ? ` · about ${hit.concerns.name} (${hit.concerns.role.toLowerCase()})` : ''),
    list: listName.get(hit.listId) ?? LIST_TYPE_LABELS[hit.listType] ?? '',
    similarity: `${Math.round(hit.score)}%`,
    decision:
      hit.decision === 'confirmed'
        ? 'Same person: match confirmed'
        : hit.decision === 'cleared'
          ? 'Not the same person: ruled out'
          : 'Waiting for a decision',
    reason: hit.reason || '–',
    by: hit.decidedBy
      ? `${hit.decidedBy}${hit.decidedAt ? ', ' + formatDate(hit.decidedAt) : ''}`
      : '–',
    tone:
      hit.decision === 'cleared'
        ? 'ok'
        : hit.decision === 'confirmed' && hit.listType === 'sanctions'
          ? 'bad'
          : 'warn',
  }));
  const screenedParties = screening?.screened ?? [];
  const screeningNote = screening
    ? `${
        entityKind && screenedParties.length
          ? `The ${entityKind} and ${screenedParties.length - 1} related ${screenedParties.length === 2 ? 'person' : 'people'} were screened`
          : 'Screened'
      } on ${formatDateTime(screening.ranAt)} by ${screening.ranBy || 'unknown'} against ${screening.lists.length} ${screening.lists.length === 1 ? 'list' : 'lists'}. ${
        decisions.length
          ? 'Every possible match was decided by a person.'
          : 'No possible matches came back.'
      }`
    : 'Screening was not run on this report.';

  const am = report.adverseMedia;
  const needsMedia = rowById.get('media');
  const media: ReportModel['media'] = staff
    ? null
    : {
        status:
          am.status === 'done'
            ? am.findings.length
              ? `${am.findings.length} ${am.findings.length === 1 ? 'result' : 'results'} reviewed`
              : 'Nothing found'
            : am.status === 'skipped'
              ? 'Skipped'
              : am.status === 'unavailable'
                ? 'Could not run'
                : 'Not run',
        note:
          am.status === 'done'
            ? `Searched on ${formatDate(am.ranAt)} by ${am.ranBy || 'unknown'}. The search is AI-assisted: it sorts what it finds on the web, and a person made each decision shown here.`
            : am.status === 'skipped'
              ? `${needsMedia ? 'Optional' : 'Not required'} for a ${lower(band)} rating under RMCP version ${version}. Skipped by ${am.ranBy || signedBy}${am.skipReason ? ': ' + am.skipReason : '.'}`
              : am.status === 'unavailable'
                ? `The check could not run${am.error ? ': ' + am.error : '.'}`
                : 'No adverse media check was run on this report.',
        findings: am.findings.map((f) => ({
          source: [f.source, formatDate(f.date)].filter((s) => s && s !== '–').join(', '),
          what: f.title + (f.summary ? '. ' + f.summary : ''),
          aiView:
            f.aiView === 'relevant'
              ? 'May be relevant'
              : f.aiView === 'possibly'
                ? 'Possibly relevant'
                : 'Not adverse',
          decision:
            f.decision === 'relevant'
              ? `Relevant${f.decidedBy ? ' · ' + f.decidedBy : ''}`
              : f.decision === 'dismissed'
                ? `Not relevant${f.decidedBy ? ' · ' + f.decidedBy : ''}`
                : f.aiView === 'not_adverse'
                  ? 'No decision needed'
                  : 'Waiting for a decision',
        })),
      };

  const competence: ReportModel['competence'] = staff
    ? rows
        .filter((r) => !SHOWN_ELSEWHERE.has(r.id))
        .map((r) => ({
          check: r.name + (r.need === 'optional' ? ' (optional)' : ''),
          basis: r.basis,
          result:
            r.status === 'done'
              ? r.evidence || 'On file'
              : r.need === 'optional' && r.status === 'todo'
                ? 'Not recorded'
                : REQUIREMENT_TEXT[r.status],
          tone: r.status === 'done' ? 'ok' : r.need === 'optional' ? 'na' : 'warn',
        }))
    : [];

  const evidenceOf = (reqId: string, fallback: string) => {
    const row = rowById.get(reqId);
    if (!row) return 'Not required for this rating';
    return row.status === 'done' ? row.evidence || 'On file' : fallback;
  };
  // What the report itself recorded comes first. Only a report with no frozen
  // copy falls back to the person's record as it is today.
  const told = snapshot?.relationship ?? relationshipOf(report);
  const today = snapshot ? null : record;
  const relationship: Pair[] = staff
    ? []
    : [
        {
          label: 'Purpose of the relationship',
          value: told.purpose || today?.purpose || 'Not recorded',
        },
        {
          label: 'Expected payments',
          value: told.expectedPayments || today?.expectedPayments || 'Not recorded',
        },
        {
          label: 'Expected yearly value',
          value: told.expectedValue || today?.expectedValue || 'Not recorded',
        },
        {
          label: 'Source of funds',
          value: told.sourceOfFunds || evidenceOf('sof', 'Not recorded'),
        },
        { label: 'Source of funds evidence', value: evidenceOf('sofdoc', 'Outstanding') },
        ...(told.sourceOfWealth ? [{ label: 'Source of wealth', value: told.sourceOfWealth }] : []),
        { label: 'Source of wealth evidence', value: evidenceOf('sow', 'Outstanding') },
        { label: 'Tax residence', value: evidenceOf('tax', 'Not recorded') },
        {
          label: 'Closer monitoring',
          value: (snapshot ? snapshot.closeMonitoring : record?.closeMonitoring)
            ? 'Switched on'
            : 'Not switched on',
        },
      ];

  // ── Page 4 ────────────────────────────────────────────────────────────────
  const requirements = rows.map((r) => ({
    ...r,
    evidenceText:
      r.status === 'done'
        ? (r.evidence || 'On file') + (r.recordedAt ? ` · ${formatDate(r.recordedAt)}` : '')
        : r.need === 'optional' && r.status === 'todo'
          ? 'Not recorded'
          : REQUIREMENT_TEXT[r.status],
    documentsText: (documentsById.get(r.id) ?? [])
      .map((d) => `${d.name}, uploaded ${formatDate(d.uploadedAt)}`)
      .join('; '),
    tone: (r.status === 'done' ? 'ok' : r.need === 'optional' ? 'na' : 'warn') as CheckTone,
  }));
  const required = rows.filter((r) => r.need === 'required');
  const requirementsMet = {
    done: required.filter((r) => r.status === 'done').length,
    required: required.length,
  };

  const declaration = stopped
    ? `This report on ${name} was stopped on ${date} and was not signed off. It is kept as a record of what was checked and what was found.`
    : `I have checked the results in this report and I am satisfied that it reflects what Navigate Wealth knows about ${name} on ${date}. ${
        staff
          ? 'I have no reason to doubt this person’s honesty, integrity or competence for the role.'
          : 'I do not know of anything that makes this relationship suspicious or unusual.'
      }`;

  const signatures: ReportModel['signatures'] = [
    {
      name: report.finalisedBy || report.createdByName || 'Not signed',
      line: stopped
        ? `Prepared · ${formatDate(report.createdAt)}`
        : `Prepared and signed off · ${formatDate(report.finalisedAt || report.updatedAt)}`,
    },
    report.approvedAt
      ? {
          name: report.approvedBy,
          line: `Approved · ${formatDate(report.approvedAt)}`,
          note: report.approvalNote,
        }
      : waiting
        ? { name: 'Awaiting approval', line: rule.approver }
        : stopped
          ? { name: 'Not approved', line: 'Report stopped' }
          : { name: 'No further approval needed', line: `${RISK_BAND_LABELS[band]} rating` },
  ];

  const history = [...report.history]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((h) => ({ at: formatDateTime(h.at), what: h.what, by: h.by || 'System' }));

  const kept = snapshot?.retentionYears ?? options.retentionYears;
  const years = kept && kept >= 5 ? kept : 5;
  const signOffNote =
    report.approvedAt && report.approvedBy && report.approvedBy === report.finalisedBy
      ? 'Prepared and approved by the same person.'
      : '';
  const recordKeeping = `This report, the evidence it refers to and the list versions used are kept for at least ${years} years after ${
    staff ? 'employment ends' : 'the relationship ends'
  } (FICA s23). It must not be shown to ${
    staff ? 'anyone outside the firm' : 'the client'
  } without the compliance officer’s agreement.`;

  const role = staff
    ? person?.roleLabel || 'Staff member'
    : entityKind
      ? entity?.entityType || (entityKind === 'trust' ? 'Trust' : 'Company')
      : 'Client';
  const idText = entityKind ? '' : maskIdNumber(report.identity.idNumber || person?.idNumber || '');
  const subtitle = [
    role,
    entity?.registrationNumber,
    idText && `ID ${idText}`,
    !staff && options.adviserName && `adviser ${options.adviserName}`,
    report.reason,
  ]
    .filter(Boolean)
    .join(' · ');

  // ── Company and trust: details, ownership and control ──────────────────────
  const yesNo = (value: boolean, detail: string) =>
    value ? `Yes${detail ? `: ${detail}` : ''}` : 'No';
  const entityIdentity: Pair[] = entity
    ? [
        {
          label: entityKind === 'trust' ? 'Name of the trust' : 'Registered name',
          value: entity.name,
        },
        ...(entityKind === 'company'
          ? [{ label: 'Trading name', value: entity.tradingName || 'Same as registered' }]
          : []),
        {
          label: registrationLabel(entity.kind),
          value: entity.registrationNumber || 'Not recorded',
        },
        {
          label: entityKind === 'trust' ? 'Type of trust' : 'Type of entity',
          value: entity.entityType || 'Not recorded',
        },
        {
          label: entityKind === 'trust' ? 'Country' : 'Country of incorporation',
          value: entity.country || 'Not recorded',
        },
        {
          label: entityKind === 'trust' ? 'Address' : 'Registered address',
          value: entity.registeredAddress || 'Not recorded',
        },
        ...(entityKind === 'company' && entity.operatingAddress
          ? [{ label: 'Operating address', value: entity.operatingAddress }]
          : []),
        {
          label: entityKind === 'trust' ? 'Purpose of the trust' : 'Nature of the business',
          value: entity.business || 'Not recorded',
        },
        { label: 'Tax number', value: entity.taxNumber || 'Not recorded' },
        ...(entityKind === 'company'
          ? [
              { label: 'Listed on an exchange', value: yesNo(entity.listed, entity.exchange) },
              { label: 'Regulated entity', value: yesNo(entity.regulated, entity.regulator) },
            ]
          : entity.beneficiariesDetermined
            ? [
                {
                  label: 'How beneficiaries are determined',
                  value: entity.beneficiariesDetermined,
                },
              ]
            : []),
        { label: 'Document seen', value: entityCheck.documentType || 'Not recorded' },
        {
          label: 'Details confirmed',
          value: entityCheck.confirmed
            ? `${formatDate(entityCheck.confirmedAt)} by ${entityCheck.confirmedBy || 'unknown'}, document seen ${formatDate(entityCheck.documentSeenOn)}`
            : 'Not yet',
        },
        ...(entityCheck.notes ? [{ label: 'Notes', value: entityCheck.notes }] : []),
      ]
    : [{ label: 'Record', value: `The ${entityKind || 'entity'} record could not be found.` }];

  const ownerBasis = new Map((owned?.owners ?? []).map((o) => [o.person.id, o.basis]));
  const screenedIds = new Set(screenedParties.map((p) => p.personId));
  const ownership: ReportModel['ownership'] =
    entityKind && entity && owned
      ? {
          basis: OWNERSHIP_TIER_LABELS[owned.tier],
          gaps: owned.gaps,
          note: frozenEntity
            ? `The people behind the ${entityKind} are shown as they stood on ${formatDate(report.snapshot?.takenAt)}, when the report was ${report.approvedAt ? 'approved' : 'signed off'}. Later changes are on its record, not here.`
            : `The people behind the ${entityKind} are shown as its record stands today: a report that was not signed off keeps no frozen record.`,
          rows: entity.relatedPersons.map((p) => {
            const hits = (screening?.hits ?? []).filter((h) => h.concerns?.personId === p.id);
            const [screeningText, screeningTone]: [string, CheckTone] = !screening
              ? ['Not screened', 'warn']
              : !screenedIds.has(p.id)
                ? ['Not screened on this report', 'warn']
                : hits.some((h) => h.decision === 'confirmed')
                  ? ['Match confirmed', 'bad']
                  : hits.some((h) => h.decision === 'open')
                    ? ['Waiting for a decision', 'warn']
                    : hits.length
                      ? ['Possible match ruled out', 'ok']
                      : ['No match', 'ok'];
            return {
              name:
                p.fullName +
                (p.personType === 'natural' ? '' : ` (a ${p.personType})`) +
                (p.idNumber
                  ? ` · ${p.personType === 'natural' ? `ID ${maskIdNumber(p.idNumber)}` : `Reg ${p.idNumber}`}`
                  : ''),
              roles: rolesText(p, entity.kind),
              holding:
                p.percentage === null
                  ? ''
                  : `${p.percentage}%${p.holding ? ` ${p.holding === 'indirect' ? 'indirectly' : 'directly'}` : ''}`,
              beneficialOwner: ownerBasis.has(p.id) ? `Yes: ${ownerBasis.get(p.id)}` : '',
              identity: p.verified
                ? `Verified: ${p.documentSeen}, ${formatDate(p.verifiedOn)}${p.verifiedBy ? `, ${p.verifiedBy}` : ''}`
                : p.notVerifiedReason
                  ? `Not verified: ${p.notVerifiedReason}`
                  : 'Not verified',
              identityTone: p.verified ? 'ok' : 'warn',
              screening: screeningText,
              screeningTone,
              exposure: p.pep ? `Politically exposed: ${p.pepCategory || 'yes'}` : '',
            };
          }),
        }
      : null;

  return {
    report,
    staff,
    entityKind,
    version,
    name,
    firstName,
    eyebrow: staff
      ? 'Staff screening report'
      : entityKind === 'trust'
        ? 'Trust risk report'
        : entityKind === 'company'
          ? 'Company risk report'
          : 'Client risk report',
    subtitle,
    date,
    score,
    scoreBand,
    band,
    bandLabel,
    lowestAllowed:
      scored.alwaysHigh.length || relevantMedia.length || entityHasForeignPep(entity)
        ? 'high'
        : scored.atLeastMedium.length || pep || exposedBehind
          ? 'medium'
          : '',
    mediumFrom: framework.mediumFrom,
    highFrom: framework.highFrom,
    summary,
    rule,
    outcome,
    tiles,
    drivers,
    factors,
    totals,
    identityTitle: entityKind
      ? entityKind === 'trust'
        ? 'Trust details'
        : 'Company details'
      : 'Identity',
    identity: entityKind ? entityIdentity : personIdentity,
    identityNote: entityKind
      ? `The details were confirmed by a person who read the registration document. There is no connection to ${entityKind === 'trust' ? 'the Master’s Office' : 'CIPC'}, so nothing here was checked against ${entityKind === 'trust' ? 'the Master’s records' : 'the companies register'}. Each related person’s identity was verified by a person who looked at their document.`
      : 'Identity is verified by a person who looks at the document and compares the photo. A Home Affairs link is not connected, so nothing here was checked against the population register.',
    ownership,
    screeningNote,
    lists,
    decisions,
    media,
    competence,
    relationship,
    requirements,
    requirementsMet,
    frozen: Boolean(snapshot),
    requirementsNote,
    signOffNote,
    declaration,
    signatures,
    history,
    recordKeeping,
    legalBasis: `${FOOTER_FIRM} ${
      staff
        ? 'Prepared under FIC Directive 8 (employee screening for competence and integrity) and the fit and proper requirements.'
        : 'Prepared under section 42 of the Financial Intelligence Centre Act 38 of 2001.'
    }`,
  };
}

/** "Risk report RR-2026-0042 Thandi Nkosi.pdf" */
export function reportFileName(model: Pick<ReportModel, 'report' | 'name'>): string {
  const safe = `${model.report.number} ${model.name}`.replace(/[^\w .-]+/g, '').trim();
  return `Risk report ${safe}.pdf`;
}
