/**
 * The facts Home's plan is built from, read off the overview hook's view
 * model: the same policies, analyses and totals the adviser's overview shows.
 */
import {
  extractRetirementResults,
  extractRiskFinalNeeds,
  ownCover,
  type OverviewPolicy as Policy,
} from '../../admin/modules/client-management';
import type { HomePlanFacts, PlanAreaId } from './homePlan';

/** A goal's standing as the goals analysis grades it, in Home's verdict words. */
const GOAL_VERDICT: Record<string, 'on-track' | 'review' | 'shortfall'> = {
  'on-track': 'on-track',
  overfunded: 'on-track',
  'slight-shortfall': 'review',
  'moderate-shortfall': 'review',
  'significant-shortfall': 'shortfall',
};

/** Each goal's verdict in a published investment analysis (`results.goalResults`). */
function investmentGoals(raw: Record<string, unknown> | null | undefined) {
  const results = (raw?.results ?? raw?.calculations) as { goalResults?: unknown } | undefined;
  const list = Array.isArray(results?.goalResults) ? results.goalResults : [];
  // An unknown grade counts as at risk, as goalLinksByPolicyId reads it.
  return list.map(
    (r) => GOAL_VERDICT[(r as { goalStatus?: string })?.goalStatus ?? ''] ?? 'review',
  );
}

/** The part of `useClientOverviewData`'s result this reads. */
export interface OverviewForHome {
  fnaStatuses: HomePlanFacts['fnaStatuses'];
  gapAnalysis: HomePlanFacts['gapAnalysis'];
  fnaResultsMap: Record<string, Record<string, unknown> | null>;
  policiesByCategory: Record<string, Policy[] | undefined>;
  pillars: ReadonlyArray<{
    id: string;
    policyCount: number;
    monthlyPremium: number;
    primaryValue: string;
  }>;
  retirementCurrentValue: number;
  investmentCurrentValue: number;
}

/** Pillar ids in the overview, by plan area. */
const PILLAR_ID: Record<PlanAreaId, string> = {
  risk: 'risk-planning',
  medical: 'medical-aid',
  retirement: 'retirement',
  investment: 'investment',
  estate: 'estate',
};

const AREAS: PlanAreaId[] = ['risk', 'medical', 'retirement', 'investment', 'estate'];

/** The people on the medical aid besides the client; undefined where no policy records them. */
function schemeDependants(policies: Policy[]): number | undefined {
  const recorded = policies
    .map((p) => p.data?.medical_aid_dependents)
    .filter((n) => n !== undefined && n !== null && n !== '' && Number(n) >= 0);
  return recorded.length > 0 ? recorded.reduce<number>((s, n) => s + Number(n), 0) : undefined;
}

export function deriveHomeFacts(view: OverviewForHome): HomePlanFacts {
  const pillar = (area: PlanAreaId) => view.pillars.find((p) => p.id === PILLAR_ID[area]);
  const byArea = <T>(pick: (area: PlanAreaId) => T) =>
    Object.fromEntries(AREAS.map((area) => [area, pick(area)])) as Record<PlanAreaId, T>;
  const published = (key: string) =>
    view.fnaStatuses.some((f) => f.key === key && f.status === 'published');

  const medical = pillar('medical');

  return {
    fnaStatuses: view.fnaStatuses,
    gapAnalysis: view.gapAnalysis,
    policyCounts: byArea((area) => pillar(area)?.policyCount ?? 0),
    premiums: byArea((area) => pillar(area)?.monthlyPremium ?? 0),
    totalLifeCover: ownCover(view.policiesByCategory.risk ?? [], 'risk_life_cover'),
    lifeCoverNeeded: published('risk')
      ? extractRiskFinalNeeds(view.fnaResultsMap.risk).find((n) => n.riskType === 'life')?.grossNeed
      : undefined,
    medicalPlanName: medical && medical.policyCount > 0 ? medical.primaryValue : undefined,
    dependantCount: schemeDependants(view.policiesByCategory.medical ?? []),
    retirementSaved: view.retirementCurrentValue,
    investmentValue: view.investmentCurrentValue,
    investmentGoals: published('investment') ? investmentGoals(view.fnaResultsMap.investment) : [],
    retirementResults: published('retirement')
      ? extractRetirementResults(view.fnaResultsMap.retirement)
      : null,
  };
}
