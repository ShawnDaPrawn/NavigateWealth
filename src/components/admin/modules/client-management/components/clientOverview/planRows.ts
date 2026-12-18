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
import { extractRetirementResults, extractRiskFinalNeeds } from './fnaExtract';
import { fmt } from './format';
import type { GapItem } from './gapAnalysis';
import { ownCover, type GapStatus, type Policy } from './policyFields';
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

/** The four risk needs, from the Risk analysis's final needs when published. */
function riskRows(input: PlanInputs): PlanRow[] {
  const analysis = analysisLine('risk', input);
  const published = isPublished('risk', input.fnaStatuses);
  const needs = published ? extractRiskFinalNeeds(input.fnaResultsMap.risk) : [];
  const defs = [
    { need: 'Life cover', gapLabel: 'Life Cover', types: ['life'], keys: ['risk_life_cover'] },
    {
      need: 'Severe illness',
      gapLabel: 'Severe Illness Cover',
      types: ['severeIllness'],
      keys: ['risk_severe_illness'],
    },
    {
      need: 'Disability',
      gapLabel: 'Disability Cover',
      types: ['disability'],
      keys: ['risk_disability'],
    },
    {
      need: 'Income protection',
      gapLabel: 'Income Protection',
      types: ['incomeProtectionTemporary', 'incomeProtectionPermanent'],
      keys: ['risk_temporary_icb', 'risk_permanent_icb'],
    },
  ];
  return defs.map((def) => {
    const matched = needs.filter((n) => def.types.includes(n.riskType));
    if (matched.length === 0) {
      const held = ownCover(input.policies.risk, ...def.keys);
      return {
        need: def.need,
        ...(published ? measured('unmeasured') : UNANALYSED),
        inPlace: held > 0 ? money(held) : NONE,
        recommended: DASH,
        gap: DASH,
        analysis,
      };
    }
    const inPlace = matched.reduce((s, n) => s + n.existingCoverTotal, 0);
    const need = matched.reduce((s, n) => s + n.grossNeed, 0);
    const shortfall = matched.reduce((s, n) => s + Math.max(0, n.netShortfall), 0);
    // An adviser override is published as the final recommendation. The row
    // keeps the calculated need and gap, which its status is read from, and
    // says the adviser's figure beside the gap.
    const overridden = matched.some((n) => n.finalRecommendedCover !== n.netShortfall);
    const advised = matched.reduce((s, n) => s + Math.max(0, n.finalRecommendedCover), 0);
    return {
      need: def.need,
      ...measured(gapStatus(input.gapAnalysis, def.gapLabel)),
      inPlace: inPlace > 0 ? money(inPlace) : NONE,
      coverRatio: ratio(inPlace, need),
      recommended: money(need),
      gap: shortfall > 0 ? money(shortfall) : NONE,
      gapNote: overridden
        ? advised > 0
          ? `Adviser recommends ${money(advised)} more`
          : 'Adviser recommends no more cover'
        : undefined,
      analysis,
    };
  });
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
