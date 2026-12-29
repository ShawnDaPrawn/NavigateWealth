/**
 * The single financial-health score at the head of the overview: on the
 * staff's page, the client's Home and in the PDF.
 *
 * Pure functions: no React, no hooks, no I/O.
 */
import type { KPIStatus } from '../../constants';
import { extractRetirementResults } from './fnaExtract';
import type { GapItem } from './gapAnalysis';

/** The indicators listed under the score. */
export const HEALTH_INDICATORS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'dti', label: 'Debt to income' },
  { id: 'savings_rate', label: 'Retirement saving rate' },
  { id: 'emergency_fund', label: 'Emergency fund' },
  { id: 'insurance_coverage', label: 'Insurance coverage' },
  { id: 'retirement_progress', label: 'Retirement progress' },
];

export type HealthTone = 'ok' | 'warn' | 'bad';

/** How a score reads: its number, the word beside it and the colour of both. */
export interface HealthReading {
  value: string;
  label: string;
  /** Left out while there is no score: nothing on file is not bad health. */
  tone?: HealthTone;
}

export function healthReading(score: number | null): HealthReading {
  if (score === null) return { value: '—', label: 'Not enough on file yet' };
  const value = String(score);
  if (score >= 75) return { value, label: 'Strong', tone: 'ok' };
  if (score >= 50) return { value, label: 'Fair', tone: 'warn' };
  return { value, label: score >= 25 ? 'Needs Work' : 'Getting Started', tone: 'bad' };
}

export interface HealthScoreInputs {
  /** The figures of `kpiValues.ts`, the ones listed under the score among them. */
  indicators: ReadonlyArray<{ id: string; status: KPIStatus }>;
  gapAnalysis: GapItem[];
  fnaStatuses: ReadonlyArray<{ loading?: boolean; status?: string }>;
  grossMonthly: number;
  profile:
    | {
        taxNumber?: unknown;
        emergencyContactName?: unknown;
        familyMembers?: unknown[];
        assets?: unknown[];
        liabilities?: unknown[];
      }
    | null
    | undefined;
  retirementFnaPublished: boolean;
  retirementFnaResult: Record<string, unknown> | null;
  netWorth: number;
}

/**
 * Derive the 0–100 financial-health score from gap analysis, FNA completeness,
 * profile completeness, retirement shortfall and net worth, or `null` while
 * none of the indicators under it has a figure: worked out all the same, a new
 * client's score is a red "16" made of a tax number and a net worth of zero.
 */
export function deriveHealthScore(inputs: HealthScoreInputs): number | null {
  const listed = new Set(HEALTH_INDICATORS.map((i) => i.id));
  if (!inputs.indicators.some((i) => listed.has(i.id) && i.status !== 'no-data')) return null;

  const {
    gapAnalysis,
    fnaStatuses,
    grossMonthly,
    profile: p,
    retirementFnaPublished,
    retirementFnaResult,
    netWorth,
  } = inputs;

  let score = 0;
  let maxScore = 0;

  // Coverage health (30 points) — only scored when FNA-driven gaps exist
  if (gapAnalysis.length > 0) {
    gapAnalysis.forEach((gap) => {
      const weight = 30 / gapAnalysis.length;
      maxScore += weight;
      if (gap.status === 'good') score += weight;
      else if (gap.status === 'caution') score += weight * 0.5;
      // 'gap' and 'none' contribute 0
    });
  }

  // FNA completeness (25 points)
  fnaStatuses.forEach((fna) => {
    if (fna.loading) return;
    const weight = 25 / fnaStatuses.length;
    maxScore += weight;
    if (fna.status === 'published') score += weight;
    else if (fna.status === 'draft') score += weight * 0.3;
  });

  // Profile completeness (20 points)
  const profileChecks = [
    !!grossMonthly,
    !!p?.taxNumber,
    !!p?.emergencyContactName,
    (p?.familyMembers || []).length > 0,
    (p?.assets || []).length > 0 || (p?.liabilities || []).length > 0,
  ];
  profileChecks.forEach((check) => {
    const weight = 20 / profileChecks.length;
    maxScore += weight;
    if (check) score += weight;
  });

  // Savings rate (15 points) — only scored when Retirement FNA is published
  if (retirementFnaPublished) {
    const retResults = extractRetirementResults(retirementFnaResult);
    maxScore += 15;
    if (retResults) {
      if (!retResults.hasShortfall) score += 15;
      else if (retResults.capitalShortfall < retResults.requiredCapital * 0.3) score += 10;
      else if (retResults.capitalShortfall < retResults.requiredCapital * 0.6) score += 5;
    }
  }

  // Net worth positive (10 points)
  maxScore += 10;
  if (netWorth > 0) score += 10;
  else if (netWorth === 0) score += 5;

  return maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
}
