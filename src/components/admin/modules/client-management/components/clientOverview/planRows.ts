/**
 * "The plan" on the adviser's client Overview: for each need, what is in
 * place against what the published needs analysis recommends.
 *
 * Pure. The amounts come from the published analyses (the same payloads the
 * gap analysis reads); the status of each row is the gap analysis's own, so
 * the table never disagrees with "What needs doing" or the pillar scores.
 * An area with no published analysis still gets its row: what the policies
 * hold, and the state of that analysis, with no recommendation invented.
 */
import { format } from 'date-fns';
import {
  extractRetirementResults,
  extractRiskFinalNeeds,
  incomeNeeds,
  type RiskFinalNeed,
} from './fnaExtract';
import { fmt } from './format';
import type { GapItem } from './gapAnalysis';
import { incomeBenefit, ownCover, type GapStatus, type Policy } from './policyFields';
import type { ClientOverviewData } from './useClientOverviewData';

export type PlanStatus = 'healthy' | 'review' | 'shortfall' | 'unmeasured';

export interface PlanRow {
  need: string;
  status: PlanStatus;
  /** Pill text: the status, or why there is none. */
  statusLabel: string;
  inPlace: string;
  /** In place as a share of the recommendation (0–1), when both are amounts. */
  coverRatio?: number;
  recommended: string;
  gap: string;
  /** A line under the gap, e.g. the extra monthly saving that closes it. */
  gapNote?: string;
  analysis: string;
}

export interface PlanFnaStatus {
  key: string;
  status: string;
  publishedAt?: string;
  loading?: boolean;
}

export interface PlanInputs {
  fnaResultsMap: Record<string, Record<string, unknown> | null>;
  fnaStatuses: PlanFnaStatus[];
  gapAnalysis: GapItem[];
  policies: {
    risk: Policy[];
    medical: Policy[];
    estate: Policy[];
  };
  retirementValue: number;
  investmentValue: number;
  hasTaxNumber: boolean;
  /**
   * Who reads the analysis line: the adviser ("Risk, published 3 Sep 2026")
   * or the client ("Reviewed 3 Sep 2026"). Adviser when left out.
   */
  audience?: 'adviser' | 'client';
}

const NONE = 'None';
const DASH = '—';

const money = (n: number) => fmt(Math.round(n)).replace('R ', 'R\u00a0');

const AREA: Record<string, string> = {
  risk: 'Risk',
  medical: 'Medical aid',
  retirement: 'Retirement',
  investment: 'Investment',
  tax: 'Tax',
  estate: 'Estate',
};

function publishedOn(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : ` ${format(date, 'd MMM yyyy')}`;
}

/** "Risk, published 3 Sep 2026" / "Retirement, in progress" / ... */
/** "Reviewed 3 Sep 2026" / "Review under way" / ...: the client's words. */
function clientLine(item: PlanFnaStatus | undefined): string {
  if (!item) return 'Not reviewed yet';
  if (item.loading) return 'Loading';
  switch (item.status) {
    case 'published':
      return `Reviewed${publishedOn(item.publishedAt)}`;
    case 'draft':
    case 'client_draft':
      return 'Review under way';
    case 'submitted':
      return 'With your adviser';
    case 'error':
      return 'Could not be read';
    default:
      return 'Not reviewed yet';
  }
}

function analysisLine(key: string, input: PlanInputs): string {
  const statuses = input.fnaStatuses;
  const area = AREA[key] ?? key;
  const item = statuses.find((s) => s.key === key);
  if (input.audience === 'client') return clientLine(item);
  if (!item) return `${area}, not started`;
  if (item.loading) return `${area}, loading`;
  switch (item.status) {
    case 'published':
      return `${area}, published${publishedOn(item.publishedAt)}`;
    case 'draft':
    case 'client_draft':
      return `${area}, in progress`;
    case 'submitted':
      return `${area}, submitted by the client`;
    case 'error':
      return `${area}, could not be read`;
    default:
      return `${area}, not started`;
  }
}

function isPublished(key: string, statuses: PlanFnaStatus[]): boolean {
  return statuses.some((s) => s.key === key && s.status === 'published');
}

const FROM_GAP: Record<GapStatus, PlanStatus> = {
  good: 'healthy',
  caution: 'review',
  gap: 'shortfall',
  none: 'unmeasured',
};

const STATUS_LABEL: Record<Exclude<PlanStatus, 'unmeasured'>, string> = {
  healthy: 'Healthy',
  review: 'Review',
  shortfall: 'Shortfall',
};

function measured(status: PlanStatus): Pick<PlanRow, 'status' | 'statusLabel'> {
  return status === 'unmeasured'
    ? { status, statusLabel: 'Not measured' }
    : { status, statusLabel: STATUS_LABEL[status] };
}

const UNANALYSED = { status: 'unmeasured' as const, statusLabel: 'No analysis' };

function gapStatus(gaps: GapItem[], label: string): PlanStatus {
  const item = gaps.find((g) => g.label === label);
  return item ? FROM_GAP[item.status] : 'unmeasured';
}

const ratio = (inPlace: number, need: number) =>
  need > 0 ? Math.max(0, Math.min(1, inPlace / need)) : undefined;

const monthly = (n: number) => `${money(n)} a month`;

/** A need the published analysis measured. Cover recorded since then counts (`coverSince.ts`). */
function measuredRiskRow(
  need: string,
  found: RiskFinalNeed,
  status: PlanStatus,
  analysis: string,
  amount: (n: number) => string,
): PlanRow {
  const shortfall = Math.max(0, found.netShortfall);
  // An adviser override is published as the final recommendation. The row
  // keeps the calculated need and gap, which its status is read from, and
  // says the adviser's figure beside the gap.
  const advised = Math.max(0, found.finalRecommendedCover);
  return {
    need,
    ...measured(status),
    inPlace: found.existingCoverTotal > 0 ? amount(found.existingCoverTotal) : NONE,
    coverRatio: ratio(found.existingCoverTotal, found.grossNeed),
    recommended: amount(found.grossNeed),
    gap: shortfall > 0 ? amount(shortfall) : NONE,
    gapNote:
      found.finalRecommendedCover === found.netShortfall
        ? undefined
        : advised > 0
          ? `Adviser recommends ${amount(advised)} more`
          : 'Adviser recommends no more cover',
    analysis:
      found.coverSince > 0 ? `${analysis}, plus ${amount(found.coverSince)} since` : analysis,
  };
}

/** The risk needs, from the Risk analysis's final needs when published. */
function riskRows(input: PlanInputs): PlanRow[] {
  const analysis = analysisLine('risk', input);
  const published = isPublished('risk', input.fnaStatuses);
  const needs = published ? extractRiskFinalNeeds(input.fnaResultsMap.risk) : [];
  const unmeasuredRow = (need: string, held: string): PlanRow => ({
    need,
    ...(published ? measured('unmeasured') : UNANALYSED),
    inPlace: held,
    recommended: DASH,
    gap: DASH,
    analysis,
  });
  const own = (key: string) => ownCover(input.policies.risk, key);
  const lumpSums = [
    { need: 'Life cover', gapLabel: 'Life Cover', type: 'life', key: 'risk_life_cover' },
    {
      need: 'Severe illness',
      gapLabel: 'Severe Illness Cover',
      type: 'severeIllness',
      key: 'risk_severe_illness',
    },
    {
      need: 'Disability',
      gapLabel: 'Disability Cover',
      type: 'disability',
      key: 'risk_disability',
    },
  ].map((def) => {
    const found = needs.find((n) => n.riskType === def.type);
    const held = own(def.key);
    return found
      ? measuredRiskRow(
          def.need,
          found,
          gapStatus(input.gapAnalysis, def.gapLabel),
          analysis,
          money,
        )
      : unmeasuredRow(def.need, held > 0 ? money(held) : NONE);
  });
  // The gap analysis has one line for both income benefits, the worse covered
  // one, so each row here is judged by its own need and by the same rule.
  const income = incomeNeeds(needs).map((found) =>
    measuredRiskRow(
      found.riskType === 'incomeProtectionTemporary'
        ? 'Income protection, temporary'
        : 'Income protection, permanent',
      found,
      found.netShortfall > 0 ? 'shortfall' : 'healthy',
      analysis,
      monthly,
    ),
  );
  if (income.length > 0) return [...lumpSums, ...income];
  const held = incomeBenefit(own('risk_temporary_icb'), own('risk_permanent_icb'));
  const pays = held
    ? `${monthly(held.first)}${held.then ? `, then ${money(held.then)}` : ''}`
    : NONE;
  return [...lumpSums, unmeasuredRow('Income protection', pays)];
}

function plans(count: number): string {
  if (count === 0) return 'No medical aid on record';
  return `${count} ${count === 1 ? 'plan' : 'plans'}`;
}

/** "Comprehensive cover, MSA recommended (FNA)" -> "Comprehensive cover, MSA recommended". */
function withoutSource(text: string): string {
  return text.replace(/\s*\((?:per )?FNA(?: recommended)?\)\s*$/i, '').trim();
}

function medicalRow(input: PlanInputs): PlanRow {
  const analysis = analysisLine('medical', input);
  const inPlace = plans(input.policies.medical.length);
  const gap = input.gapAnalysis.find((g) => g.label === 'Medical Aid');
  if (!isPublished('medical', input.fnaStatuses) || !gap) {
    return { need: 'Medical aid', ...UNANALYSED, inPlace, recommended: DASH, gap: DASH, analysis };
  }
  const status = FROM_GAP[gap.status];
  return {
    need: 'Medical aid',
    ...measured(status),
    inPlace,
    recommended: withoutSource(gap.recommended),
    gap: status === 'healthy' ? NONE : 'No cover',
    analysis,
  };
}

function retirementRow(input: PlanInputs): PlanRow {
  const analysis = analysisLine('retirement', input);
  const results = isPublished('retirement', input.fnaStatuses)
    ? extractRetirementResults(input.fnaResultsMap.retirement)
    : null;
  if (!results) {
    return {
      need: 'Retirement',
      ...UNANALYSED,
      inPlace: input.retirementValue > 0 ? `${money(input.retirementValue)} saved` : NONE,
      recommended: DASH,
      gap: DASH,
      analysis,
    };
  }
  const shortfall = results.hasShortfall ? results.capitalShortfall : 0;
  return {
    need: 'Retirement',
    ...measured(gapStatus(input.gapAnalysis, 'Retirement Savings')),
    inPlace: `${money(results.projectedCapital)} projected`,
    coverRatio: ratio(results.projectedCapital, results.requiredCapital),
    recommended: money(results.requiredCapital),
    gap: shortfall > 0 ? money(shortfall) : NONE,
    gapNote:
      shortfall > 0 && results.requiredAdditionalContribution > 0
        ? `${money(results.requiredAdditionalContribution)} more a month closes it`
        : undefined,
    analysis,
  };
}

function investmentRow(input: PlanInputs): PlanRow {
  return {
    need: 'Investments',
    // The investment analysis records goals, not a target amount to measure against.
    ...(isPublished('investment', input.fnaStatuses) ? measured('unmeasured') : UNANALYSED),
    inPlace: input.investmentValue > 0 ? money(input.investmentValue) : NONE,
    recommended: DASH,
    gap: DASH,
    analysis: analysisLine('investment', input),
  };
}

function estateRow(input: PlanInputs): PlanRow {
  const analysis = analysisLine('estate', input);
  const gap = input.gapAnalysis.find((g) => g.label === 'Estate Planning');
  const inPlace = input.policies.estate.length > 0 ? 'Estate plan on record' : 'No will on record';
  if (!isPublished('estate', input.fnaStatuses) || !gap) {
    return { need: 'Estate', ...UNANALYSED, inPlace, recommended: DASH, gap: DASH, analysis };
  }
  const status = FROM_GAP[gap.status];
  return {
    need: 'Estate',
    ...measured(status),
    inPlace,
    recommended: 'A valid will and estate plan',
    gap: status === 'healthy' ? NONE : 'No estate plan',
    analysis,
  };
}

function taxRow(input: PlanInputs): PlanRow {
  return {
    need: 'Tax',
    ...(isPublished('tax', input.fnaStatuses) ? measured('unmeasured') : UNANALYSED),
    inPlace: input.hasTaxNumber ? 'Tax number on file' : 'No tax number on file',
    recommended: DASH,
    gap: DASH,
    analysis: analysisLine('tax', input),
  };
}

export function planRows(input: PlanInputs): PlanRow[] {
  return [
    ...riskRows(input),
    medicalRow(input),
    retirementRow(input),
    investmentRow(input),
    estateRow(input),
    taxRow(input),
  ];
}

/** The plan rows for an overview, as the adviser's Overview and the client's Home show them. */
export function planRowsFor(
  overview: Pick<
    ClientOverviewData,
    | 'fnaResultsMap'
    | 'fnaStatuses'
    | 'gapAnalysis'
    | 'policiesByCategory'
    | 'retirementCurrentValue'
    | 'investmentCurrentValue'
    | 'p'
  >,
  audience: 'adviser' | 'client' = 'adviser',
): PlanRow[] {
  return planRows({
    fnaResultsMap: overview.fnaResultsMap,
    fnaStatuses: overview.fnaStatuses,
    gapAnalysis: overview.gapAnalysis,
    policies: {
      risk: overview.policiesByCategory.risk ?? [],
      medical: overview.policiesByCategory.medical ?? [],
      estate: overview.policiesByCategory.estate ?? [],
    },
    retirementValue: overview.retirementCurrentValue,
    investmentValue: overview.investmentCurrentValue,
    hasTaxNumber: !!overview.p?.taxNumber?.trim(),
    audience,
  });
}
