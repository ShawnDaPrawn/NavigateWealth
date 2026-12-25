/**
 * Reading published-FNA payloads into typed shapes.
 *
 * Split out of `clientOverviewUtils.ts` (1,650 lines), itself an earlier
 * extraction from `ClientOverviewTab.tsx`. Pure functions — no React, no
 * hooks, no I/O.
 */

// ── FNA result parsers (read published-FNA payloads into typed shapes) ────

export interface RiskFinalNeed {
  riskType: string;
  label: string;
  grossNeed: number;
  existingCoverTotal: number;
  /** Older results can omit the amount, which differs from reporting zero. */
  coverRecorded?: boolean;
  netShortfall: number;
  /**
   * The additional cover the adviser published: their override, else the
   * calculated shortfall. A payload without it reads as the shortfall.
   */
  finalRecommendedCover: number;
}

/** Extract finalNeeds from a published Risk Planning FNA payload. */
export function extractRiskFinalNeeds(
  raw: Record<string, unknown> | null | undefined,
): RiskFinalNeed[] {
  if (!raw) return [];
  const needs = raw.finalNeeds as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(needs)) return [];
  return needs.map((n) => ({
    riskType: (n.riskType as string) || '',
    label: (n.label as string) || '',
    grossNeed: Number(n.grossNeed) || 0,
    existingCoverTotal: Number(n.existingCoverTotal) || 0,
    coverRecorded:
      (typeof n.existingCoverTotal === 'number' ||
        (typeof n.existingCoverTotal === 'string' && n.existingCoverTotal.trim() !== '')) &&
      Number.isFinite(Number(n.existingCoverTotal)),
    netShortfall: Number(n.netShortfall) || 0,
    finalRecommendedCover:
      n.finalRecommendedCover == null
        ? Number(n.netShortfall) || 0
        : Number(n.finalRecommendedCover) || 0,
  }));
}

/**
 * Compare current personal cover with a published need. Keep the adviser's
 * figures intact. When the cover no longer supports the published verdict,
 * ask for review rather than inventing a new recommendation. Older analyses
 * can specify the shortfall without recording the amount held.
 */
export function assessRiskCover(needs: RiskFinalNeed[], held: number, ...types: string[]) {
  const matched = needs.filter((n) => types.includes(n.riskType));
  if (!matched.length) return undefined;
  const grossNeed = matched.reduce((sum, n) => sum + Math.max(0, n.grossNeed), 0);
  const netShortfall = matched.reduce((sum, n) => sum + Math.max(0, n.netShortfall), 0);
  const recorded = matched.reduce((sum, n) => sum + n.existingCoverTotal, 0);
  const known = matched.every((n) => n.coverRecorded ?? n.existingCoverTotal > 0);
  const needsReview =
    grossNeed > 0 &&
    ((netShortfall === 0 && held < grossNeed) ||
      (netShortfall > 0 && (held >= grossNeed || (known && held !== recorded))));
  return { grossNeed, netShortfall, needsReview };
}

export interface RetirementFnaResults {
  hasShortfall: boolean;
  capitalShortfall: number;
  requiredCapital: number;
  projectedCapital: number;
  totalRecommendedContribution: number;
  requiredAdditionalContribution: number;
  percentageOfIncome: number;
}

/** Extract retirement calculation results from a published Retirement FNA payload. */
export function extractRetirementResults(
  raw: Record<string, unknown> | null | undefined,
): RetirementFnaResults | null {
  if (!raw) return null;
  const results = (raw.results || raw.calculations) as Record<string, unknown> | undefined;
  if (!results) return null;
  return {
    hasShortfall: !!results.hasShortfall,
    capitalShortfall: Number(results.capitalShortfall) || 0,
    requiredCapital: Number(results.requiredCapital) || 0,
    projectedCapital: Number(results.projectedCapital) || 0,
    totalRecommendedContribution: Number(results.totalRecommendedContribution) || 0,
    requiredAdditionalContribution: Number(results.requiredAdditionalContribution) || 0,
    percentageOfIncome: Number(results.percentageOfIncome) || 0,
  };
}
