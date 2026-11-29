/**
 * Risk Management and Compliance Programme (RMCP) — the firm's own rules for
 * rating clients and staff, as data.
 *
 * FICA s42 requires an accountable institution to have a programme that says
 * how it rates each client and what each rating requires. The Act prescribes
 * neither weights nor bands, so everything here is configuration: the admin
 * edits it in Compliance → RMCP → Configuration, a draft becomes a version when
 * the key individual approves it, and every risk report records the version it
 * was scored under.
 *
 * Imported by the SPA and by the Deno edge function, so it must stay free of
 * path aliases and runtime imports.
 */

export const RMCP_SCHEMA_VERSION = 1 as const;

export type SubjectKind = 'individual' | 'staff' | 'company' | 'trust';
export const SUBJECT_KINDS: readonly SubjectKind[] = ['individual', 'staff', 'company', 'trust'];
export const SUBJECT_KIND_LABELS: Record<SubjectKind, string> = {
  individual: 'Individual clients',
  staff: 'Staff members',
  company: 'Companies',
  trust: 'Trusts',
};

export type RiskBand = 'low' | 'medium' | 'high';
export const RISK_BANDS: readonly RiskBand[] = ['low', 'medium', 'high'];
export const RISK_BAND_LABELS: Record<RiskBand, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

/** Highest points one answer may carry. */
export const MAX_ANSWER_POINTS = 10;

export interface RmcpAnswer {
  label: string;
  /** 0 (no risk) to {@link MAX_ANSWER_POINTS}. */
  points: number;
  /** Choosing this answer rates the subject High whatever the total. */
  alwaysHigh?: boolean;
  /** Choosing this answer rates the person at least Medium, whatever the score. */
  atLeastMedium?: boolean;
}

/** Where an answer can be pre-filled from. The adviser always confirms it. */
export type AnswerSource =
  | ''
  | 'declaration-pep'
  | 'declaration-tax'
  | 'declaration-funds'
  | 'profile-nationality'
  | 'entity-pep';

export const ANSWER_SOURCE_LABELS: Record<AnswerSource, string> = {
  '': 'Ask the adviser every time',
  'declaration-pep': 'Client’s declaration: politically exposed',
  'declaration-tax': 'Client’s declaration: tax residence',
  'declaration-funds': 'Client’s declaration: source of funds',
  'profile-nationality': 'Profile: nationality',
  'entity-pep': 'Company or trust record: politically exposed people behind it',
};

/** Questions whose answer says whether the subject is politically exposed. */
const PEP_SOURCES: ReadonlySet<AnswerSource> = new Set<AnswerSource>([
  'declaration-pep',
  'entity-pep',
]);

export interface RmcpQuestion {
  id: string;
  text: string;
  source?: AnswerSource;
  answers: RmcpAnswer[];
}

export interface RmcpFactor {
  id: string;
  name: string;
  description: string;
  /** Percentage of the total score. All factors in a framework add up to 100. */
  weight: number;
  questions: RmcpQuestion[];
}

export interface BandRule {
  /** Name of the due diligence level, shown on the report. */
  dueDiligence: string;
  reviewMonths: number;
  approver: string;
  note: string;
}

export type Need = 'required' | 'optional' | 'none';
export const NEED_LABELS: Record<Need, string> = {
  required: 'Required',
  optional: 'Optional',
  none: 'Not needed',
};

export interface DueDiligenceRequirement {
  id: string;
  name: string;
  /** Section of the Act, or "RMCP" for the firm's own rule. */
  basis: string;
  low: Need;
  medium: Need;
  high: Need;
  /** The Act requires it for every rating: it cannot be lowered or removed. */
  statutory?: boolean;
}

export interface OverrideRule {
  id: string;
  when: string;
  outcome: string;
  basis: string;
  /** Comes from the Act: the wording can change, the rule cannot be removed. */
  locked?: boolean;
}

export interface RmcpFramework {
  kind: SubjectKind;
  /** A draft framework can be configured but reports cannot be started for it. */
  status: 'live' | 'draft';
  /** Scores from this value up are Medium. */
  mediumFrom: number;
  /** Scores from this value up are High. */
  highFrom: number;
  factors: RmcpFactor[];
  bandRules: Record<RiskBand, BandRule>;
  requirements: DueDiligenceRequirement[];
  overrides: OverrideRule[];
}

export interface BusinessRiskRow {
  id: string;
  area: string;
  observation: string;
  inherent: RiskBand;
  controls: string;
  residual: RiskBand;
}

export interface RmcpSettings {
  complianceOfficer: string;
  deputy: string;
  approver: string;
  retentionYears: number;
  trainingMonths: number;
  staffScreeningMonths: number;
  /** Name similarity, 0–100, from which a list entry is a possible match. */
  matchThreshold: number;
  useDateOfBirth: boolean;
  /** Days before a list is flagged as out of date. */
  listStaleDays: number;
  advisersMayRaise: boolean;
}

export interface RmcpAutomation {
  /** Create the draft review report this many days before the rating expires. */
  draftLeadDays: number;
  rescreenOnListChange: boolean;
  copyLastAnswers: boolean;
  createAdviserTask: boolean;
  escalateOverdueDays: number;
  /** Profile changes that start a new report straight away. */
  triggers: {
    identity: boolean;
    address: boolean;
    declarations: boolean;
    adviserFlag: boolean;
  };
  blockApprovalWithoutReport: boolean;
}

export interface RmcpConfig {
  schemaVersion: typeof RMCP_SCHEMA_VERSION;
  /** "3.2". A draft carries the version it will become. */
  version: string;
  status: 'live' | 'draft' | 'replaced';
  approvedAt: string;
  approvedBy: string;
  changeSummary: string;
  updatedAt: string;
  frameworks: Record<SubjectKind, RmcpFramework>;
  businessRisk: BusinessRiskRow[];
  settings: RmcpSettings;
  automation: RmcpAutomation;
}

// ============================================================================
// Scoring
// ============================================================================

/** Question id → index of the chosen answer. */
export type RmcpAnswers = Record<string, number>;

export interface FactorScore {
  id: string;
  name: string;
  weight: number;
  /** Weighted score, 0 to `weight`. */
  score: number;
}

export interface RmcpScore {
  /** 0–100, rounded. */
  total: number;
  /** The band the total falls in, before any override. */
  scoreBand: RiskBand;
  /** The band after "always High" answers. */
  band: RiskBand;
  factors: FactorScore[];
  /** Labels of the chosen answers that force High. */
  alwaysHigh: string[];
  /** Labels of the chosen answers that rule out a Low rating. */
  atLeastMedium: string[];
  /** The chosen answer to the politically exposed question, when it is not "No". */
  declaredPep: string;
  answered: number;
  questions: number;
}

export function bandForScore(framework: RmcpFramework, total: number): RiskBand {
  if (total >= framework.highFrom) return 'high';
  if (total >= framework.mediumFrom) return 'medium';
  return 'low';
}

/**
 * Score a set of answers. Each factor's points are taken as a share of the
 * most that factor could score, then scaled by the factor's weight, so adding
 * a question to a factor never changes how much the factor counts.
 */
export function scoreAnswers(framework: RmcpFramework, answers: RmcpAnswers): RmcpScore {
  let total = 0;
  let answered = 0;
  let questions = 0;
  const alwaysHigh: string[] = [];
  const atLeastMedium: string[] = [];
  let declaredPep = '';
  const factors = framework.factors.map((factor) => {
    let points = 0;
    let max = 0;
    for (const question of factor.questions) {
      questions += 1;
      max += Math.max(0, ...question.answers.map((a) => a.points));
      const chosen = question.answers[answers[question.id]];
      if (!chosen) continue;
      answered += 1;
      points += chosen.points;
      if (chosen.alwaysHigh) alwaysHigh.push(chosen.label);
      else if (chosen.atLeastMedium) atLeastMedium.push(chosen.label);
      if (question.source && PEP_SOURCES.has(question.source) && chosen.points > 0) {
        declaredPep = chosen.label;
      }
    }
    const score = max > 0 ? (points / max) * factor.weight : 0;
    total += score;
    return { id: factor.id, name: factor.name, weight: factor.weight, score };
  });
  const rounded = Math.round(total);
  const scoreBand = bandForScore(framework, rounded);
  return {
    total: rounded,
    scoreBand,
    band: alwaysHigh.length
      ? 'high'
      : atLeastMedium.length && scoreBand === 'low'
        ? 'medium'
        : scoreBand,
    factors,
    alwaysHigh,
    atLeastMedium,
    declaredPep,
    answered,
    questions,
  };
}

const BAND_ORDER: Record<RiskBand, number> = { low: 0, medium: 1, high: 2 };

/** A manual rating may raise the calculated band; only an approver may lower it. */
export function isRaise(from: RiskBand, to: RiskBand): boolean {
  return BAND_ORDER[to] > BAND_ORDER[from];
}

export function requirementsForBand(
  framework: RmcpFramework,
  band: RiskBand,
): Array<DueDiligenceRequirement & { need: Exclude<Need, 'none'> }> {
  return framework.requirements
    .filter((r) => r[band] !== 'none')
    .map((r) => ({ ...r, need: r[band] as Exclude<Need, 'none'> }));
}

/** Add whole months to a YYYY-MM-DD date, clamping to the month's last day. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return '';
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

// ============================================================================
// Validation
// ============================================================================

/**
 * Everything that would make a configuration unsafe to approve, in words the
 * admin can act on. An empty list means it can go live.
 */
export function validateRmcpConfig(config: RmcpConfig): string[] {
  const problems: string[] = [];
  for (const kind of SUBJECT_KINDS) {
    const fw = config.frameworks[kind];
    const name = SUBJECT_KIND_LABELS[kind];
    if (!fw) {
      problems.push(`${name}: the framework is missing.`);
      continue;
    }
    const weight = fw.factors.reduce((sum, f) => sum + (Number(f.weight) || 0), 0);
    if (weight !== 100) problems.push(`${name}: weights add up to ${weight}%, not 100%.`);
    if (!(fw.mediumFrom >= 1 && fw.mediumFrom < fw.highFrom && fw.highFrom <= 99)) {
      problems.push(`${name}: Medium must start above 0 and below High.`);
    }
    for (const factor of fw.factors) {
      if (!factor.name.trim()) problems.push(`${name}: a risk factor has no name.`);
      if (factor.weight > 0 && factor.questions.length === 0) {
        problems.push(`${name}: “${factor.name}” has a weight but no questions.`);
      }
      for (const q of factor.questions) {
        if (!q.text.trim()) problems.push(`${name}: a question in “${factor.name}” has no text.`);
        if (q.answers.length < 2) {
          problems.push(`${name}: “${q.text}” needs at least two answers.`);
        }
        for (const a of q.answers) {
          if (!a.label.trim()) problems.push(`${name}: “${q.text}” has an empty answer.`);
          if (!(a.points >= 0 && a.points <= MAX_ANSWER_POINTS)) {
            problems.push(`${name}: points for “${a.label}” must be 0 to ${MAX_ANSWER_POINTS}.`);
          }
        }
      }
    }
    for (const r of fw.requirements) {
      if (
        r.statutory &&
        (r.low !== 'required' || r.medium !== 'required' || r.high !== 'required')
      ) {
        problems.push(`${name}: “${r.name}” is required by the Act for every rating.`);
      }
    }
    for (const band of RISK_BANDS) {
      if (!(fw.bandRules[band]?.reviewMonths > 0)) {
        problems.push(`${name}: ${RISK_BAND_LABELS[band]} needs a review interval.`);
      }
    }
  }
  if (!(config.settings.retentionYears >= 5)) {
    problems.push('Records must be kept for at least 5 years (FICA s23).');
  }
  return problems;
}

/** "3.2" → "3.3". */
export function nextMinorVersion(version: string): string {
  const [major, minor] = version.split('.').map((n) => parseInt(n, 10));
  return `${Number.isFinite(major) ? major : 1}.${(Number.isFinite(minor) ? minor : 0) + 1}`;
}

/** What FICA s42 says the programme must cover, and where this module covers it. */
export const PROGRAMME_CONTENTS: ReadonlyArray<{ topic: string; basis: string; section: string }> =
  [
    {
      topic:
        'How we identify and assess money laundering, terrorist financing and proliferation financing risk',
      basis: 's42(2)(a)',
      section: 'Business risk assessment',
    },
    {
      topic: 'How we rate each client and what each rating requires',
      basis: 's42(2)(b)–(c)',
      section: 'Questions and scoring; Ratings and due diligence',
    },
    {
      topic: 'How we establish and verify identity, including beneficial owners',
      basis: 's42(2)(d)–(g)',
      section: 'Ratings and due diligence',
    },
    {
      topic: 'How we identify politically exposed persons and what we do next',
      basis: 's42(2)(h)–(i)',
      section: 'Override rules',
    },
    {
      topic: 'How we keep looking at a client after onboarding',
      basis: 's42(2)(j)–(k)',
      section: 'Automation',
    },
    {
      topic: 'When we decline or end a relationship',
      basis: 's42(2)(l)–(m)',
      section: 'Override rules',
    },
    {
      topic: 'How we screen against sanctions lists and what we do on a match',
      basis: 's42(2)(n)–(o)',
      section: 'Screening lists',
    },
    {
      topic: 'How we find and report suspicious and reportable transactions',
      basis: 's42(2)(p)–(q)',
      section: 'Reporting and records',
    },
    {
      topic: 'What records we keep, where, and for how long',
      basis: 's42(2)(r)',
      section: 'Reporting and records',
    },
    {
      topic: 'Who is responsible, and how staff are screened and trained',
      basis: 's42(2)(s); s42A; s43; Directive 8',
      section: 'Roles and training',
    },
    {
      topic: 'How the programme is approved, reviewed and kept up to date',
      basis: 's42(2B)–(2C)',
      section: 'Versions and approval',
    },
  ];
