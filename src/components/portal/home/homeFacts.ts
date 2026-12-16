/**
 * The facts Home's plan is built from, read off the overview hook's view
 * model: the same policies, analyses and totals the adviser's overview shows.
 */
import {
  extractRetirementResults,
  extractRiskFinalNeeds,
} from '../../admin/modules/client-management/components/clientOverview/fnaExtract';
import {
  ownCover,
  type Policy,
} from '../../admin/modules/client-management/components/clientOverview/policyFields';
import type { HomePlanFacts, PlanAreaId } from './homePlan';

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
  profile?: { familyMembers?: Array<{ isFinanciallyDependent?: boolean }> } | null;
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
    dependantCount: (view.profile?.familyMembers ?? []).filter((m) => m.isFinanciallyDependent)
      .length,
    retirementSaved: view.retirementCurrentValue,
    investmentValue: view.investmentCurrentValue,
    retirementResults: published('retirement')
      ? extractRetirementResults(view.fnaResultsMap.retirement)
      : null,
  };
}
