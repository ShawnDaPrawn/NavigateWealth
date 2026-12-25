/**
 * The client's plan on Home: five areas, each either reviewed (measured
 * against a needs analysis the practice published) or not.
 *
 * Pure: the overview hook supplies the facts, this decides what the client is
 * told. The rule throughout: an area the practice has not reviewed shows what
 * the client holds and never a verdict. "On track", "Review" and "Shortfall"
 * appear only against a published analysis.
 */
import { format } from 'date-fns';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';

/** `05 Dec 2026`, or '' when the value is not a readable date. */
export function formatDay(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : format(date, 'dd MMM yyyy');
}

export type PlanAreaId = 'risk' | 'medical' | 'retirement' | 'investment' | 'estate';

export type PlanAreaStatus = 'on-track' | 'review' | 'shortfall' | 'not-reviewed';

/** The verdict words, the same on every screen. */
export const PLAN_STATUS_LABEL: Record<PlanAreaStatus, string> = {
  'on-track': 'On track',
  review: 'Review',
  shortfall: 'Shortfall',
  'not-reviewed': 'Not reviewed',
};

export interface PlanArea {
  id: PlanAreaId;
  title: string;
  subtitle: string;
  status: PlanAreaStatus;
  /** The main fact, e.g. "Life cover R4,200,000". */
  headline: string;
  /** Against the analysis, e.g. "of R6,000,000 needed". Only when reviewed. */
  against?: string;
  /** What has not been done yet, for an area that is not reviewed. */
  note?: string;
  /** What the client pays a month for the area; 0 when nothing. */
  monthly: number;
  /**
   * What is in place as a share of what the analysis says is needed, as a
   * percentage (capped at 100). Only where both figures exist: life cover and the
   * retirement projection. No bar is drawn without it.
   */
  progress?: number;
  /** Where the area's policies are. */
  href: string;
}

function shareOf(have: number, need: number | undefined): number | undefined {
  if (!need || need <= 0) return undefined;
  return have >= need ? 100 : Math.max(0, Math.min(99.9, Math.round((have / need) * 1000) / 10));
}

interface RetirementOutlook {
  reviewed: boolean;
  saved: number;
  monthlyIn: number;
  projected?: number;
  required?: number;
  /** Extra a month the analysis says closes the gap; 0 when there is none. */
  extraMonthly?: number;
}

export interface HomePlan {
  areas: PlanArea[];
  reviewedCount: number;
  /** none: no area reviewed; partial: some; full: all five. */
  state: 'none' | 'partial' | 'full';
  /** When the newest published analysis behind the plan was published. */
  lastReviewedAt?: string;
  retirement: RetirementOutlook;
  /** The client's own life cover (no business cover, no other benefits). */
  lifeCover: number;
}

type GapStatus = 'good' | 'caution' | 'gap' | 'none';

export interface HomePlanFacts {
  /** Status per needs-analysis key (`risk`, `medical`, ...), as batch status gives it. */
  fnaStatuses: ReadonlyArray<{ key: string; status?: string; publishedAt?: string }>;
  gapAnalysis: ReadonlyArray<{ label: string; status: GapStatus }>;
  policyCounts: Record<PlanAreaId, number>;
  premiums: Record<PlanAreaId, number>;
  totalLifeCover: number;
  /** The life cover the published risk analysis says is needed, if it says. */
  lifeCoverNeeded?: number;
  medicalPlanName?: string;
  /** Covered by the named medical scheme, when recorded. */
  dependantCount?: number;
  retirementSaved: number;
  investmentValue: number;
  /**
   * Each goal's standing in the published investment (goals) analysis, as
   * `goalLinksByPolicyId` grades it: short, at risk, or on track.
   */
  investmentGoals?: ReadonlyArray<Exclude<PlanAreaStatus, 'not-reviewed'>>;
  retirementResults?: {
    projectedCapital: number;
    requiredCapital: number;
    requiredAdditionalContribution: number;
  } | null;
}

const AREA_GAPS: Record<PlanAreaId, string[]> = {
  risk: ['Life Cover', 'Disability Cover', 'Severe Illness Cover', 'Income Protection'],
  medical: ['Medical Aid'],
  retirement: ['Retirement Savings'],
  investment: [], // graded by its goals instead: goalsVerdict
  estate: ['Estate Planning'],
};

function verdict(gaps: HomePlanFacts['gapAnalysis'], labels: string[]): PlanAreaStatus {
  const statuses = gaps.filter((g) => labels.includes(g.label)).map((g) => g.status);
  if (statuses.includes('gap')) return 'shortfall';
  if (statuses.includes('caution')) return 'review';
  return 'on-track';
}

/** The worst goal decides; a published analysis with no goal measured is not "on track". */
function goalsVerdict(goals: HomePlanFacts['investmentGoals'] = []): PlanAreaStatus {
  if (goals.includes('shortfall')) return 'shortfall';
  if (goals.includes('review') || goals.length === 0) return 'review';
  return 'on-track';
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function deriveHomePlan(facts: HomePlanFacts): HomePlan {
  const published = new Map(
    facts.fnaStatuses.filter((f) => f.status === 'published').map((f) => [f.key, f]),
  );
  const isReviewed = (id: PlanAreaId) => published.has(id);
  const statusOf = (id: PlanAreaId): PlanAreaStatus => {
    if (!isReviewed(id)) return 'not-reviewed';
    if (id === 'investment') return goalsVerdict(facts.investmentGoals);
    return verdict(facts.gapAnalysis, AREA_GAPS[id]);
  };
  const goals = facts.investmentGoals ?? [];

  const retirementResults = isReviewed('retirement') ? facts.retirementResults : null;
  const dependants =
    facts.dependantCount === undefined
      ? ''
      : facts.dependantCount > 0
        ? `, you and ${plural(facts.dependantCount, 'dependant', 'dependants')}`
        : ', you';

  const areas: PlanArea[] = [
    {
      id: 'risk',
      title: 'Protection',
      subtitle: 'If you die, fall ill or cannot work',
      status: statusOf('risk'),
      headline:
        facts.totalLifeCover > 0
          ? `Life cover ${formatCurrencyWhole(facts.totalLifeCover)}`
          : 'No life cover on record',
      against:
        isReviewed('risk') && facts.lifeCoverNeeded
          ? `of ${formatCurrencyWhole(facts.lifeCoverNeeded)} needed`
          : undefined,
      note: isReviewed('risk') ? undefined : 'Not yet measured against what your family would need',
      monthly: facts.premiums.risk,
      progress: isReviewed('risk')
        ? shareOf(facts.totalLifeCover, facts.lifeCoverNeeded)
        : undefined,
      href: '/dashboard/risk-management',
    },
    {
      id: 'medical',
      title: 'Medical aid',
      subtitle: 'Hospital and day-to-day cover',
      status: statusOf('medical'),
      headline:
        facts.policyCounts.medical > 0
          ? `${facts.medicalPlanName || 'Medical aid'}${dependants}`
          : 'No medical aid on record',
      note: isReviewed('medical') ? undefined : 'Not yet checked against what you need',
      monthly: facts.premiums.medical,
      href: '/dashboard/medical-aid',
    },
    {
      id: 'retirement',
      title: 'Retirement',
      subtitle: 'Money for when you stop working',
      status: statusOf('retirement'),
      headline: retirementResults
        ? `On course for ${formatCurrencyWhole(retirementResults.projectedCapital)}`
        : `${formatCurrencyWhole(facts.retirementSaved)} saved across ${plural(
            facts.policyCounts.retirement,
            'fund',
            'funds',
          )}`,
      against: retirementResults
        ? `of ${formatCurrencyWhole(retirementResults.requiredCapital)} needed`
        : undefined,
      note: isReviewed('retirement') ? undefined : 'Not yet projected to the day you retire',
      monthly: facts.premiums.retirement,
      progress: retirementResults
        ? shareOf(retirementResults.projectedCapital, retirementResults.requiredCapital)
        : undefined,
      href: '/dashboard/retirement-planning',
    },
    {
      id: 'investment',
      title: 'Investments',
      subtitle: 'Money you can reach before retirement',
      status: statusOf('investment'),
      headline: `${formatCurrencyWhole(facts.investmentValue)} across ${plural(
        facts.policyCounts.investment,
        'investment',
        'investments',
      )}`,
      note: !isReviewed('investment')
        ? 'Not yet checked against your goals and risk profile'
        : goals.length === 0
          ? 'No goal measured yet'
          : `${goals.filter((g) => g === 'on-track').length} of ${plural(goals.length, 'goal', 'goals')} on track`,
      monthly: facts.premiums.investment,
      href: '/dashboard/investment-management',
    },
    {
      id: 'estate',
      title: 'Estate',
      subtitle: 'Your will and what happens to your estate',
      status: statusOf('estate'),
      headline: isReviewed('estate') ? 'Estate plan reviewed' : 'Estate plan not reviewed yet',
      note: isReviewed('estate') ? undefined : 'Your will can be started in the will builder',
      monthly: facts.premiums.estate,
      href: '/dashboard/estate-planning',
    },
  ];

  const reviewedCount = areas.filter((a) => a.status !== 'not-reviewed').length;
  const lastReviewedAt = areas
    .map((a) => published.get(a.id)?.publishedAt)
    .filter((d): d is string => typeof d === 'string' && !Number.isNaN(Date.parse(d)))
    .sort()
    .pop();

  return {
    areas,
    reviewedCount,
    state: reviewedCount === 0 ? 'none' : reviewedCount === areas.length ? 'full' : 'partial',
    lastReviewedAt,
    lifeCover: facts.totalLifeCover,
    retirement: {
      reviewed: !!retirementResults,
      saved: facts.retirementSaved,
      monthlyIn: facts.premiums.retirement,
      projected: retirementResults?.projectedCapital,
      required: retirementResults?.requiredCapital,
      extraMonthly: retirementResults
        ? Math.max(0, retirementResults.requiredAdditionalContribution)
        : undefined,
    },
  };
}

/** The line under the greeting. */
export function planSummary(plan: HomePlan, adviserFirstName: string | undefined): string {
  const who = adviserFirstName || 'Your adviser';
  if (plan.state === 'none')
    return `${who} has not reviewed your plan yet. This is what you hold today.`;
  if (plan.state === 'full') return 'All five of your plan areas have been reviewed.';
  return `${who} has reviewed ${plan.reviewedCount} of your five plan areas.`;
}
