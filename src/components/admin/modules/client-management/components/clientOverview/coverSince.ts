/**
 * Cover recorded after a risk analysis was published.
 *
 * An analysis counts the cover of the day it was published. The usual next step
 * is that the client takes out what it recommends, and the overview then said
 * "Life cover R 2 000 000 across 1 policy" and, on the same page, "None in
 * place" and the whole shortfall. So the client's own cover recorded since
 * counts against each need, until the adviser publishes the next analysis.
 *
 * The need stays as the adviser published it. Only cover the analysis cannot
 * have counted is added: a policy recorded after it was published, and no more
 * than the register holds above what the analysis counted, because an adviser
 * often types a client's existing cover into the analysis first and records the
 * policy afterwards. Cover through an employer stays as the analysis has it.
 */
import type { BatchFNAStatusItem } from '../../hooks/useFnaBatchStatus';
import { ownCover, type Policy } from './policyFields';

/** The register's key for the cover each need is measured against. */
const COVER_KEY: Record<string, string> = {
  life: 'risk_life_cover',
  disability: 'risk_disability',
  severeIllness: 'risk_severe_illness',
  incomeProtectionTemporary: 'risk_temporary_icb',
  incomeProtectionPermanent: 'risk_permanent_icb',
};

const num = (value: unknown): number => Number(value) || 0;

type Need = Record<string, unknown>;

/** A published risk analysis with the cover recorded since counted in, each need saying how much. */
export function withCoverSince(
  analysis: Record<string, unknown> | null,
  riskPolicies: Policy[],
): Record<string, unknown> | null {
  const publishedAt = Date.parse(String(analysis?.publishedAt ?? analysis?.published_at ?? ''));
  const recorded = riskPolicies.filter((p) => Date.parse(p.createdAt ?? '') > publishedAt);
  if (!analysis || !Array.isArray(analysis.finalNeeds) || recorded.length === 0) return analysis;

  const finalNeeds = (analysis.finalNeeds as Need[]).map((need) => {
    const key = COVER_KEY[String(need.riskType)];
    if (!key) return need;
    const total = num(need.existingCoverTotal);
    const counted = need.existingCoverPersonal ?? total - num(need.existingCoverGroup);
    const beyond = ownCover(riskPolicies, key) - num(counted);
    const coverSince = Math.min(ownCover(recorded, key), beyond);
    if (coverSince <= 0) return need;
    const short = num(need.netShortfall);
    return {
      ...need,
      coverSince,
      existingCoverPersonal: num(counted) + coverSince,
      existingCoverTotal: total + coverSince,
      netShortfall: short - coverSince,
      // What the adviser recommends on top of the cover they knew of.
      finalRecommendedCover: num(need.finalRecommendedCover ?? short) - coverSince,
    };
  });
  return { ...analysis, finalNeeds };
}

/** Every area's published analysis; null for one that is only a draft. */
export function publishedAnalyses(
  items: BatchFNAStatusItem[] = [],
  riskPolicies: Policy[] = [],
): Record<string, Record<string, unknown> | null> {
  return Object.fromEntries(
    items.map(({ key, status, data }) => {
      const published = status === 'published' ? data : null;
      return [key, key === 'risk' ? withCoverSince(published, riskPolicies) : published];
    }),
  );
}
